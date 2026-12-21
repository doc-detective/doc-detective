// The inspector's session core (ADR 01271): every op against a fake engine.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

let createInspectSession;

const PAGE_NODES = () => [
  {
    ref: "e1", role: "h1", name: "Drafts", text: "Drafts", id: null, testId: null,
    bounds: { x: 0, y: 0, width: 100, height: 20 },
    locators: [{ kind: "text", locator: { elementText: "Drafts" }, matches: 1 }],
    children: [
      {
        ref: "e2", role: "button", name: "Save", text: "Save", id: "s", testId: "save",
        bounds: { x: 0, y: 30, width: 50, height: 20 }, children: [],
        locators: [
          { kind: "text", locator: { elementText: "Save" }, matches: 1 },
          { kind: "testId", locator: { elementTestId: "save" }, matches: 1 },
          { kind: "class", locator: { elementClass: ["primary", "big"] }, matches: 1 },
        ],
      },
    ],
  },
];

const APP_XML = `<Window Name="Calc"><Button Name="One" AutomationId="num1Button" x="0" y="0" width="10" height="10"/><Edit Name="Display" AutomationId="display" x="0" y="20" width="90" height="10"/></Window>`;

// What the runner's find returns per criteria: each match's bounds and role.
const H1 = { x: 0, y: 0, width: 100, height: 20, role: "h1" };
const SAVE = { x: 0, y: 30, width: 50, height: 20, role: "button" };
const WRAPPER = { x: 0, y: 0, width: 500, height: 500, role: "div" };
const ONE = { x: 0, y: 0, width: 10, height: 10, role: "Button" };
const DISPLAY = { x: 0, y: 20, width: 90, height: 10, role: "Edit" };
const FOUND = {
  '{"elementText":"Save"}': [SAVE],
  '{"elementText":"/^Dra/"}': [H1],
  '{"elementId":"s"}': [SAVE],
  '{"elementTestId":"save"}': [SAVE],
  '{"elementAria":"Drafts"}': [H1],
  '{"elementClass":"primary"}': [SAVE],
  '{"selector":"button.primary"}': [SAVE],
  // The runner also finds a wrapper that isn't a tree node.
  '{"elementText":"Twice"}': [WRAPPER, SAVE],
  '{"elementClass":["primary","big"]}': [SAVE, WRAPPER],
  '{"selector":"~display"}': [DISPLAY],
  '{"selector":"/*/Button[1]"}': [ONE],
  '{"elementId":"num1Button"}': [ONE],
  '{"elementId":"display"}': [DISPLAY],
  // Password fields: the find reports the field's id and name (ADR 01272).
  '{"elementTestId":"password-field"}': [{ ...SAVE, role: "input", password: { id: "password", name: "password" } }],
  '{"elementId":"confirmPassword"}': [{ ...SAVE, role: "input", password: { id: "confirmPassword", name: "confirm" } }],
  '{"elementId":"pin1"}': [{ ...DISPLAY, password: { id: "pin1", name: "PIN" } }],
  '{"elementId":"pin2"}': [{ ...DISPLAY, password: { id: "104", name: "Admin key" } }],
};

function fakeEngine() {
  const calls = { run: [], start: [], execute: [], screenshot: [], find: [], closed: 0 };
  const list = [];
  return {
    calls,
    surfaces: () => list,
    start: async (surface) => {
      calls.start.push(surface);
      if (surface.app === "bad") return { status: "FAIL", description: "Couldn't start the app: it isn't installed." };
      const name = surface.name ?? "calc";
      list.push({ name, kind: "app", platform: "windows" });
      return { status: "PASS", description: "Started.", name };
    },
    openPage: async (url) => {
      if (url === "http://down/") return { status: "FAIL", description: "Couldn't open `http://down/`.", name: "chrome" };
      list.push({ name: "chrome", kind: "browser", platform: "browser" });
      return { status: "PASS", description: "Opened.", name: "chrome" };
    },
    run: async (step) => {
      calls.run.push(step);
      if (step.click?.elementText === "Missing") return { status: "FAIL", description: "Couldn't find element `Missing`." };
      return { status: "PASS", description: "Ran." };
    },
    pageSource: async () => APP_XML,
    find: async (criteria, surface) => {
      calls.find.push([criteria, surface]);
      if (criteria.elementClass && surface === "calc") throw new Error("Couldn't find elements: elementClass is not supported on app surfaces.");
      return FOUND[JSON.stringify(criteria)] || [];
    },
    // The focused field's id and name when it's a password field, else null.
    focused: null,
    async execute(script, surface) {
      calls.execute.push([script, surface]);
      if (script.includes("activeElement")) return this.focused;
      if (script.includes("document.title")) return ["http://a/next", "Next"];
      if (script.includes("location.href")) return "http://a/";
      return PAGE_NODES();
    },
    screenshot: async (file, surface) => {
      calls.screenshot.push([file, surface]);
      fs.writeFileSync(file, "png");
    },
    tabs: async () => [{ tab: 0, title: "A", url: "http://a/", active: true }],
    currentTab: async () => 0,
    close: async () => calls.closed++,
  };
}

describe("inspect session", function () {
  let dir, engine, session, output;
  before(async function () {
    ({ createInspectSession } = await import("../dist/recorder/inspect/session.js"));
  });
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-inspect-session-"));
    output = path.join(dir, "out.spec.json");
    engine = fakeEngine();
    session = createInspectSession({ engine, output });
  });
  afterEach(async () => {
    await session.handle({ op: "close" });
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const ok = async (request) => {
    const response = await session.handle(request);
    assert.equal(response.ok, true, JSON.stringify(response));
    return response.result;
  };
  const fail = async (request) => {
    const response = await session.handle(request);
    assert.equal(response.ok, false, JSON.stringify(response));
    return response.message;
  };

  it("opens a URL as a `goTo` step and starts an app as a `startSurface` step", async function () {
    assert.deepEqual(await session.open("http://a/"), { ok: true, result: { name: "chrome" } });
    assert.deepEqual(await ok({ op: "start", surface: { app: "calc.exe" } }), { name: "calc" });
    assert.deepEqual(engine.calls.start, [{ app: "calc.exe", timeout: 60000 }]);
    const spec = await ok({ op: "steps" });
    assert.deepEqual(spec.tests[0].steps, [{ goTo: "http://a/" }, { startSurface: { app: "calc.exe" } }]);
  });

  it("lists the open surfaces for the Recorder window, outside the protocol", async function () {
    assert.deepEqual(session.surfaces(), []);
    await session.open("http://a/");
    await ok({ op: "start", surface: { app: "calc.exe" } });
    assert.deepEqual(session.surfaces(), [
      { name: "chrome", kind: "browser", platform: "browser" },
      { name: "calc", kind: "app", platform: "windows" },
    ]);
    assert.match(await fail({ op: "surfaces" }), /isn't an operation/);
  });

  it("answers a surface that can't start with its own message, and doesn't keep it", async function () {
    assert.deepEqual(await session.open("http://down/"), { ok: false, message: "Couldn't open `http://down/`." });
    assert.equal(await fail({ op: "start", surface: { app: "bad" } }), "Couldn't start the app: it isn't installed.");
    assert.match(await fail({ op: "start", surface: { nope: 1 } }), /^Couldn't run the step: it isn't valid\. .+\.$/);
    assert.deepEqual((await ok({ op: "steps" })).tests[0].steps, []);
  });

  it("reads a browser page's tree without locators, cut to `depth`", async function () {
    await session.open("http://a/");
    const tree = await ok({ op: "tree" });
    assert.equal(tree[0].ref, "e1");
    assert.equal(tree[0].children[0].ref, "e2");
    assert.equal(tree[0].locators, undefined);
    assert.equal(tree[0].children[0].locators, undefined);
    assert.match(engine.calls.execute[0][0], /^return \(/);
    assert.deepEqual((await ok({ op: "tree", depth: 1 }))[0].children, []);
  });

  it("reads an app's tree from its page source, for a named surface", async function () {
    await session.open("http://a/");
    await ok({ op: "start", surface: { app: "calc.exe" } });
    const tree = await ok({ op: "tree", surface: "calc" });
    assert.deepEqual(tree.map((n) => [n.ref, n.role, n.id]), [["e1", "Button", "num1Button"], ["e2", "Edit", "display"]]);
    assert.equal(await fail({ op: "tree", surface: "nope" }), "Couldn't find surface `nope`.");
  });

  it("queries the tree by each of find's locator fields", async function () {
    await session.open("http://a/");
    const refs = async (fields) => (await ok({ op: "query", ...fields })).map((m) => m.ref);
    assert.deepEqual(await refs({ elementText: "Save" }), ["e2"]);
    assert.deepEqual(await refs({ elementText: "/^Dra/" }), ["e1"]);
    assert.deepEqual(await refs({ elementId: "s" }), ["e2"]);
    assert.deepEqual(await refs({ elementTestId: "save" }), ["e2"]);
    assert.deepEqual(await refs({ elementAria: "Drafts" }), ["e1"]);
    assert.deepEqual(await refs({ elementClass: "primary" }), ["e2"]);
    assert.deepEqual(await refs({ selector: "button.primary" }), ["e2"]);
    assert.deepEqual(await refs({ elementText: "Save", elementId: "other" }), []);
    const [match] = await ok({ op: "query", elementText: "Save" });
    assert.equal(match.matches, 1);
    assert.equal(match.element.name, "Save");
    assert.equal(match.element.children, undefined);
    assert.equal(match.element.locators, undefined);
    // `matches` is the runner's count, wrappers included.
    const twice = await ok({ op: "query", elementText: "Twice" });
    assert.deepEqual(twice.map((m) => [m.ref, m.matches]), [["e2", 2]]);
    assert.deepEqual(engine.calls.find.at(-1), [{ elementText: "Twice" }, "chrome"]);
  });

  it("refuses an elementText pattern that isn't a valid regular expression", async function () {
    await session.open("http://a/");
    assert.deepEqual(await session.handle({ op: "query", elementText: "/(/" }), {
      ok: false,
      message: "Couldn't read `/(/` as a regular expression.",
    });
  });

  it("refuses an elementText semanticMatch, which needs a decision model (ADR 01314)", async function () {
    await session.open("http://a/");
    assert.equal(
      await fail({ op: "query", selector: ".reply", elementText: { semanticMatch: "Says hi." } }),
      "Couldn't run `query`: `elementText` takes text or a `/pattern/` here, not `semanticMatch`."
    );
    assert.equal(engine.calls.find.length, 0);
  });

  it("checks every pattern in an array elementText or elementAria", async function () {
    await session.open("http://a/");
    assert.equal(await fail({ op: "query", elementText: ["Save", "/(/"] }), "Couldn't read `/(/` as a regular expression.");
    assert.equal(await fail({ op: "query", elementAria: ["/[/"] }), "Couldn't read `/[/` as a regular expression.");
    assert.equal(engine.calls.find.length, 0);
  });

  it("refuses a query with no locator field: `tree` lists everything", async function () {
    await session.open("http://a/");
    const message =
      "Couldn't run `query`: give at least one of `elementText`, `elementId`, `elementTestId`, `elementAria`, `elementClass`, or `selector`.";
    assert.deepEqual(await session.handle({ op: "query" }), { ok: false, message });
    assert.deepEqual(await session.handle({ op: "query", surface: "chrome" }), { ok: false, message });
    assert.equal(engine.calls.find.length, 0);
  });

  it("queries an app by accessibility id and by the XPath it suggests", async function () {
    await ok({ op: "start", surface: { app: "calc.exe" } });
    const refs = async (fields) => (await ok({ op: "query", ...fields })).map((m) => m.ref);
    assert.deepEqual(await refs({ selector: "~display" }), ["e2"]);
    assert.deepEqual(await refs({ selector: "/*/Button[1]" }), ["e1"]);
    assert.deepEqual(await refs({ elementId: "num1Button" }), ["e1"]);
    assert.equal(
      await fail({ op: "query", elementClass: "x" }),
      "Couldn't find elements: elementClass is not supported on app surfaces."
    );
  });

  it("saves a screenshot as a PNG it owns, removed on close", async function () {
    await session.open("http://a/");
    const { path: file } = await ok({ op: "screenshot", surface: "chrome" });
    assert.ok(path.isAbsolute(file) && file.endsWith(".png"));
    assert.ok(fs.existsSync(file));
    assert.equal(engine.calls.screenshot[0][1], "chrome");
    await ok({ op: "close" });
    assert.equal(fs.existsSync(file), false);
  });

  it("suggests rated locators and actions for a browser element", async function () {
    await session.open("http://a/");
    await ok({ op: "tree" });
    const { locator, locators, groups } = await ok({ op: "suggest", ref: "e2" });
    assert.deepEqual(locator, { elementTestId: "save" });
    assert.equal(locators[0].rating, "Recommended");
    // Counts come from the runner's find, not the tree.
    assert.equal(locators.find((l) => l.kind === "class").matches, 2);
    const find = groups.flatMap((g) => g.actions).find((a) => a.id === "find");
    assert.deepEqual(find.step, { find: { elementTestId: "save" } });
    const goTo = groups.flatMap((g) => g.actions).find((a) => a.id === "goTo");
    assert.deepEqual(goTo.step, { goTo: "http://a/" });
  });

  it("suggests app locators, with browser-only actions disabled", async function () {
    await ok({ op: "start", surface: { app: "calc.exe" } });
    await ok({ op: "tree" });
    const { locator, groups } = await ok({ op: "suggest", ref: "e2" });
    assert.deepEqual(locator, { elementId: "display" });
    const actions = groups.flatMap((g) => g.actions);
    assert.equal(actions.find((a) => a.id === "goTo").unavailable, "Browser pages only.");
    // An Edit is a text field.
    assert.equal(actions.find((a) => a.id === "type").recommended, true);
  });

  it("reads refs from the latest `tree` or `query` only, even on another surface", async function () {
    await session.open("http://a/");
    await ok({ op: "start", surface: { app: "calc.exe" } });
    await ok({ op: "tree", surface: "chrome" });
    assert.deepEqual((await ok({ op: "suggest", ref: "e2" })).locator, { elementTestId: "save" });
    // A second read numbers its elements from `e1` again, so `e2` now names the app's element.
    await ok({ op: "tree", surface: "calc" });
    assert.deepEqual((await ok({ op: "suggest", ref: "e2" })).locator, { elementId: "display" });
  });

  it("makes refs stale after a step runs or a surface starts", async function () {
    const stale = "Couldn't find element `e2`: the screen changed. Call `tree` again.";
    await session.open("http://a/");
    assert.equal(await fail({ op: "suggest", ref: "e2" }), stale);
    await ok({ op: "tree" });
    await ok({ op: "do", step: { wait: 10 }, add: false });
    assert.equal(await fail({ op: "suggest", ref: "e2" }), stale);
    await ok({ op: "query", elementText: "Save" });
    await ok({ op: "start", surface: { app: "calc.exe" } });
    assert.equal(await fail({ op: "suggest", ref: "e2" }), stale);
  });

  it("runs a valid step, keeps it only when it passes, and indexes it in the test", async function () {
    await session.open("http://a/");
    assert.deepEqual(await ok({ op: "do", step: { click: { elementText: "Save" } } }), {
      status: "PASS",
      index: 1,
      url: "http://a/next",
      title: "Next",
    });
    // The runner gets the step with its defaults.
    assert.deepEqual(engine.calls.run[0], { click: { elementText: "Save", timeout: 5000, button: "left" } });
    assert.equal(
      await fail({ op: "do", step: { click: { elementText: "Missing" } } }),
      "Couldn't run the step. Couldn't find element `Missing`."
    );
    assert.equal(
      await fail({ op: "do", step: { goTo: 5 } }),
      "Couldn't run the step: it isn't valid. `goTo` doesn't match any of its allowed forms."
    );
    assert.deepEqual(await ok({ op: "do", step: { wait: 10 }, add: false }), {
      status: "PASS",
      url: "http://a/next",
      title: "Next",
    });
    assert.equal(engine.calls.run.length, 3);
    assert.deepEqual((await ok({ op: "steps" })).tests[0].steps, [{ goTo: "http://a/" }, { click: { elementText: "Save" } }]);
  });

  it("refuses a type step that finds its field by elementText.semanticMatch (ADR 01314)", async function () {
    await session.open("http://a/");
    assert.equal(
      await fail({ op: "do", step: { type: { keys: "x", selector: "input", elementText: { semanticMatch: "Asks for a name." } } } }),
      "Couldn't run the step: the inspector can't check a field it would find by `elementText.semanticMatch` for a password."
    );
    assert.equal(engine.calls.find.length, 0);
    assert.equal(engine.calls.run.length, 0);
  });

  it("types a password with its keys but keeps record's variable in the test (ADR 01272)", async function () {
    await session.open("http://a/");
    // First password field: $PASSWORD. Special keys stay; the runner gets the real keys.
    assert.deepEqual(
      await ok({ op: "do", step: { type: { keys: ["hunter2", "$ENTER$"], elementTestId: "password-field" } } }),
      { status: "PASS", index: 1, url: "http://a/next", title: "Next", variables: ["PASSWORD"] }
    );
    assert.deepEqual(engine.calls.run[0].type.keys, ["hunter2", "$ENTER$"]);
    // The same field again keeps its variable; a second field is named from its id.
    assert.equal((await ok({ op: "do", step: { type: { keys: "again", elementTestId: "password-field" } } })).variables[0], "PASSWORD");
    assert.deepEqual((await ok({ op: "do", step: { type: { keys: "s3cret", elementId: "confirmPassword" } } })).variables, [
      "CONFIRM_PASSWORD",
    ]);
    // No locator: the focused element decides.
    engine.focused = { id: null, name: "pin" };
    assert.deepEqual((await ok({ op: "do", step: { type: "1234" } })).variables, ["PIN_PASSWORD"]);
    engine.focused = null;
    // Not a password field, only variables or special keys, or not kept: as sent, no `variables`.
    assert.deepEqual(await ok({ op: "do", step: { type: { keys: "kittens", elementText: "Save" } } }), {
      status: "PASS", index: 5, url: "http://a/next", title: "Next",
    });
    assert.equal((await ok({ op: "do", step: { type: { keys: ["$PASSWORD", "$TAB$"], elementTestId: "password-field" } } })).variables, undefined);
    assert.equal((await ok({ op: "do", step: { type: { keys: "x", elementTestId: "password-field" } }, add: false })).variables, undefined);
    const steps = (await ok({ op: "steps" })).tests[0].steps;
    assert.deepEqual(steps.slice(1), [
      { type: { keys: ["$PASSWORD", "$ENTER$"], elementTestId: "password-field" } },
      { type: { keys: "$PASSWORD", elementTestId: "password-field" } },
      { type: { keys: "$CONFIRM_PASSWORD", elementId: "confirmPassword" } },
      { type: "$PIN_PASSWORD" },
      { type: { keys: "kittens", elementText: "Save" } },
      { type: { keys: ["$PASSWORD", "$TAB$"], elementTestId: "password-field" } },
    ]);
    assert.doesNotMatch(JSON.stringify(steps), /hunter2|again|s3cret|1234/);
    assert.deepEqual(await ok({ op: "save" }), { output, steps: 7, added: 7, variables: ["PASSWORD", "CONFIRM_PASSWORD", "PIN_PASSWORD"] });
  });

  it("keeps a variable for a password field that appears only while the step runs", async function () {
    await session.open("http://a/");
    const run = engine.run;
    try {
      // The runner waits for the field, which the page adds after the check before the step.
      engine.run = async (step) => {
        FOUND['{"elementId":"late"}'] = [{ ...SAVE, role: "input", password: { id: "late", name: "password" } }];
        return run(step);
      };
      const reply = await ok({ op: "do", step: { type: { keys: "s3cret", elementId: "late" } } });
      assert.deepEqual(reply.variables, ["PASSWORD"]);
      assert.doesNotMatch(JSON.stringify((await ok({ op: "steps" })).tests[0].steps), /s3cret/);
    } finally {
      engine.run = run;
      delete FOUND['{"elementId":"late"}'];
    }
  });

  it("doesn't keep typing into a field it found neither before nor after the step", async function () {
    await session.open("http://a/");
    assert.equal(
      await fail({ op: "do", step: { type: { keys: "s3cret", elementId: "gone" } } }),
      "Couldn't check the field for a password, so the step ran but wasn't kept. Find the field with `tree`, then type into it."
    );
    assert.doesNotMatch(JSON.stringify((await ok({ op: "steps" })).tests[0].steps), /s3cret/);
    // A field it found, and found isn't a password field, is kept as typed.
    assert.equal((await ok({ op: "do", step: { type: { keys: "Ada", elementTestId: "save" } } })).variables, undefined);
  });

  it("doesn't keep typing into a field it found only on the page the step went to", async function () {
    await session.open("http://a/");
    const { run, execute } = engine;
    let page = "http://a/";
    try {
      engine.execute = async function (script, surface) {
        if (script.includes("document.title")) return [page, "Page"];
        if (script.includes("location.href")) return page;
        return execute.call(this, script, surface);
      };
      // The password field appears while the runner waits, Enter leaves the page, and the next
      // page has a plain field the same locator finds.
      engine.run = async (step) => {
        page = "http://a/next";
        FOUND['{"elementId":"late"}'] = [{ ...SAVE, role: "input" }];
        return run(step);
      };
      assert.equal(
        await fail({ op: "do", step: { type: { keys: ["s3cret", "$ENTER$"], elementId: "late" } } }),
        "Couldn't check the field for a password, so the step ran but wasn't kept. Find the field with `tree`, then type into it."
      );
      assert.doesNotMatch(JSON.stringify((await ok({ op: "steps" })).tests[0].steps), /s3cret/);
    } finally {
      Object.assign(engine, { run, execute });
      delete FOUND['{"elementId":"late"}'];
    }
  });

  it("names an app password field's variable the way record does", async function () {
    await ok({ op: "start", surface: { app: "calc.exe" } });
    await ok({ op: "do", step: { type: { keys: "one", elementId: "pin1" } } });
    assert.deepEqual((await ok({ op: "do", step: { type: { keys: "two", elementId: "pin2" } } })).variables, ["ADMIN_KEY_PASSWORD"]);
    assert.deepEqual((await ok({ op: "steps" })).tests[0].steps.slice(1), [
      { type: { keys: "$PASSWORD", elementId: "pin1" } },
      { type: { keys: "$ADMIN_KEY_PASSWORD", elementId: "pin2" } },
    ]);
  });

  it("leaves `url` and `title` out of a step's result on an app surface", async function () {
    await ok({ op: "start", surface: { app: "calc.exe" } });
    assert.deepEqual(await ok({ op: "do", step: { click: { elementId: "num1Button" } } }), { status: "PASS", index: 1 });
  });

  it("names the surface on element steps once the test has more than one surface", async function () {
    await session.open("http://a/");
    await ok({ op: "do", step: { click: { elementText: "Save" } } });
    await ok({ op: "do", step: { find: { elementText: "Drafts", surface: "chrome" } } });
    await ok({ op: "start", surface: { app: "calc.exe" } });
    await ok({ op: "do", step: { click: { elementId: "num1Button" } } });
    await ok({ op: "do", step: { wait: 10 } });
    assert.deepEqual((await ok({ op: "steps" })).tests[0].steps, [
      { goTo: "http://a/" },
      { click: { elementText: "Save", surface: "chrome" } },
      { find: { elementText: "Drafts", surface: "chrome" } },
      { startSurface: { app: "calc.exe" } },
      { click: { elementId: "num1Button", surface: { app: "calc" } } },
      { wait: 10 },
    ]);
  });

  it("saves the built spec, or a given one, and refuses an empty test", async function () {
    assert.equal(await fail({ op: "save" }), "Couldn't save: the test has no steps.");
    await session.open("http://a/");
    assert.deepEqual(await ok({ op: "save" }), { output, steps: 1, added: 1, variables: [] });
    assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")).tests[0].steps, [{ goTo: "http://a/" }]);
    const spec = { tests: [{ steps: [{ goTo: "http://b/" }, { wait: 5 }] }] };
    assert.deepEqual(await ok({ op: "save", spec }), { output, steps: 2, added: 2, variables: [] });
    assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")), spec);
    assert.match(await fail({ op: "save", spec: { tests: [{ steps: [{ goTo: 5 }] }] } }), /^Couldn't save: the test isn't valid\. /);
  });

  it("won't overwrite an `--output` that appeared after it started, but rewrites its own save", async function () {
    await session.open("http://a/");
    fs.writeFileSync(output, "theirs");
    assert.equal(
      await fail({ op: "save" }),
      `Couldn't save the recording: \`${output}\` already exists. Choose another file with \`--output\`.`
    );
    assert.equal(fs.readFileSync(output, "utf8"), "theirs");
    fs.rmSync(output);
    assert.deepEqual(await ok({ op: "save" }), { output, steps: 1, added: 1, variables: [] });
    assert.deepEqual(await ok({ op: "save" }), { output, steps: 1, added: 1, variables: [] });
  });

  it("saves and cleans up without synchronous file calls", async function () {
    await session.open("http://a/");
    await ok({ op: "screenshot", surface: "chrome" });
    const sync = { mkdirSync: fs.mkdirSync, writeFileSync: fs.writeFileSync, rmSync: fs.rmSync };
    const banned = () => {
      throw new Error("synchronous file call");
    };
    Object.assign(fs, { mkdirSync: banned, writeFileSync: banned, rmSync: banned });
    try {
      assert.deepEqual(await ok({ op: "save" }), { output, steps: 1, added: 1, variables: [] });
      assert.deepEqual(await ok({ op: "close" }), {});
    } finally {
      Object.assign(fs, sync);
    }
    assert.ok(fs.existsSync(output));
  });

  it("refuses to read the tree of an app on a platform it can't parse", async function () {
    engine.surfaces = () => [{ name: "gedit", kind: "app", platform: "linux" }];
    assert.equal(await fail({ op: "tree", surface: "gedit" }), "Couldn't read the element tree: the inspector doesn't read `linux` apps.");
  });

  it("names the operations when the op is unknown", async function () {
    assert.equal(
      await fail({ op: "dance" }),
      "Couldn't run `dance`: it isn't an operation. Use `start`, `tree`, `query`, `screenshot`, `suggest`, `do`, `tabs`, `tab`, `use`, `run`, `step`, `seek`, `breakpoints`, `edit`, `remove`, `steps`, `save`, or `close`."
    );
  });

  describe("opening a spec and run control (ADR 01284)", function () {
    let input;
    const SPEC = () => ({
      description: "Docs",
      tests: [
        { testId: "login", description: "Log in", steps: [{ goTo: "http://a/" }, { find: "Drafts" }] },
        {
          testId: "cart",
          detectSteps: false,
          steps: [{ goTo: "http://a/" }, { click: { elementText: "Save" } }, { find: "Drafts" }, { wait: 10 }],
        },
        { steps: [{ wait: 1 }] },
      ],
    });
    const PAGE = { url: "http://a/next", title: "Next" };
    const opening = (test = null, { format = "json", out } = {}) => {
      input = path.join(dir, `docs.spec.${format}`);
      fs.writeFileSync(input, "theirs");
      session = createInspectSession({ engine, output: out ?? input, opened: { spec: SPEC(), format, path: input, test } });
    };
    const stepsOf = async () => (await ok({ op: "steps" })).tests;

    it("says which tests the spec has, and runs nothing, even when the test opens with `goTo`", async function () {
      opening(1);
      assert.deepEqual(session.ready(), {
        tests: [{ testId: "login", description: "Log in", steps: 2 }, { testId: "cart", steps: 4 }, { steps: 1 }],
        test: "cart",
      });
      opening(null);
      assert.equal(session.ready().test, null);
      opening(2);
      assert.equal(session.ready().test, "Test 3");
      assert.deepEqual(engine.calls.run, []);
    });

    it("lists the one test being built when nothing was opened", async function () {
      assert.deepEqual(session.ready(), { tests: [{ steps: 0 }], test: "Test 1" });
      await session.open("http://a/");
      assert.deepEqual(await ok({ op: "use", test: "Test 1" }), { steps: [{ goTo: "http://a/" }] });
    });

    it("asks for a test before anything that needs one", async function () {
      opening(null);
      for (const request of [
        { op: "run" },
        { op: "step" },
        { op: "seek", index: 0 },
        { op: "breakpoints", set: [] },
        { op: "edit", index: 0, step: { wait: 1 } },
        { op: "remove", index: 0 },
        { op: "do", step: { wait: 1 } },
        { op: "start", surface: { app: "calc.exe" } },
      ])
        assert.equal(await fail(request), `Couldn't run \`${request.op}\`: choose a test first with \`use\`.`);
      // Trying a step, reading the spec, and saving it don't need one.
      assert.deepEqual(await ok({ op: "do", step: { wait: 1 }, add: false }), { status: "PASS" });
      const spec = await ok({ op: "steps" });
      assert.equal(spec.test, null);
      assert.equal(spec.next, null);
      assert.deepEqual(spec.tests, SPEC().tests);
    });

    it("chooses a test with `use`, by `testId` or label, and names the tests when it can't find one", async function () {
      opening(null);
      assert.deepEqual(await ok({ op: "use", test: "login" }), { steps: [{ goTo: "http://a/" }, { find: "Drafts" }] });
      assert.deepEqual(await ok({ op: "use", test: "Test 3" }), { steps: [{ wait: 1 }] });
      assert.equal(
        await fail({ op: "use", test: "ship" }),
        `Couldn't find test \`ship\` in \`${input}\`. Its tests are \`login\`, \`cart\`, Test 3.`
      );
      assert.deepEqual(engine.calls.run, []);
    });

    it("runs to a step, steps, lands a kept step before the next one, and runs to the end", async function () {
      opening(1);
      await session.open("http://a/");
      assert.deepEqual(await ok({ op: "run", to: 2 }), {
        status: "paused",
        next: 2,
        ran: [{ index: 0, status: "PASS" }, { index: 1, status: "PASS" }],
        ...PAGE,
      });
      assert.deepEqual(await ok({ op: "step" }), { status: "paused", next: 3, ran: [{ index: 2, status: "PASS" }], ...PAGE });
      assert.deepEqual(await ok({ op: "do", step: { find: "Order" } }), { status: "PASS", index: 3, ...PAGE });
      const state = await ok({ op: "steps" });
      assert.equal(state.test, "cart");
      assert.equal(state.next, 4);
      assert.deepEqual(state.results, { 0: "pass", 1: "pass", 2: "pass", 3: "pass" });
      assert.deepEqual(state.tests[1].steps.slice(3), [{ find: "Order" }, { wait: 10 }]);
      assert.deepEqual(await ok({ op: "run" }), { status: "done", next: null, ran: [{ index: 4, status: "PASS" }], ...PAGE });
      // Four steps ran and one was tried with `do`; the runner got each with its defaults.
      assert.equal(engine.calls.run.length, 5);
      assert.equal(engine.calls.run[0].goTo.url, "http://a/");
      assert.equal(state.tests[0].steps.length, 2);
    });

    it("opens Chrome for a `goTo` when no browser is open, as a URL argument does", async function () {
      opening(1);
      await ok({ op: "run", to: 1 });
      await ok({ op: "do", step: { goTo: "http://b/" }, add: false });
      assert.equal(engine.calls.run[0].goTo.surface, "chrome");
      // Once Chrome is open, later steps go to it as written.
      await session.open("http://a/");
      await ok({ op: "seek", index: 0 });
      await ok({ op: "step" });
      assert.equal(engine.calls.run[1].goTo.surface, "chrome");
      assert.equal(engine.calls.run.at(-1).goTo.surface, undefined);
      // The test keeps the step as written.
      assert.deepEqual((await stepsOf())[1].steps[0], { goTo: "http://a/" });
    });

    it("pauses on a failed step with the runner's message", async function () {
      opening(1);
      await session.open("http://a/");
      await ok({ op: "edit", index: 1, step: { click: { elementText: "Missing" } } });
      const result = await ok({ op: "run" });
      assert.deepEqual(result, {
        status: "failed",
        next: 1,
        ran: [{ index: 0, status: "PASS" }, { index: 1, status: "FAIL", message: "Couldn't find element `Missing`." }],
        ...PAGE,
      });
      assert.deepEqual((await ok({ op: "steps" })).results, { 0: "pass", 1: "fail" });
    });

    it("leaves `url` and `title` out of a run's result on an app surface", async function () {
      opening(1);
      await ok({ op: "edit", index: 0, step: { startSurface: { app: "calc.exe" } } });
      assert.deepEqual(await ok({ op: "run", to: 1 }), { status: "paused", next: 1, ran: [{ index: 0, status: "PASS" }] });
    });

    it("seeks, stops, and sets breakpoints, with each index checked", async function () {
      opening(1);
      assert.deepEqual(await ok({ op: "seek", index: 2 }), { next: 2 });
      assert.deepEqual((await ok({ op: "step" })).ran, [{ index: 2, status: "PASS" }]);
      assert.deepEqual(await ok({ op: "seek", index: null }), { next: null });
      assert.deepEqual(await ok({ op: "breakpoints", set: [3, 1] }), { breakpoints: [1, 3] });
      assert.deepEqual((await ok({ op: "run" })).next, 1);
      assert.deepEqual((await ok({ op: "steps" })).breakpoints, [1, 3]);
      assert.equal(await fail({ op: "seek", index: 9 }), "Couldn't run `seek`: the test has no step 9.");
      assert.equal(await fail({ op: "breakpoints", set: [9] }), "Couldn't run `breakpoints`: the test has no step 9.");
      assert.equal(await fail({ op: "run", to: 9 }), "Couldn't run `run`: the test has no step 9.");
    });

    it("edits and removes steps, and checks the index and the step", async function () {
      opening(1);
      assert.deepEqual(await ok({ op: "edit", index: 3, step: { wait: 20 } }), { index: 3 });
      assert.deepEqual(await ok({ op: "remove", index: 0 }), { steps: 3 });
      assert.deepEqual((await stepsOf())[1].steps, [{ click: { elementText: "Save" } }, { find: "Drafts" }, { wait: 20 }]);
      assert.equal(await fail({ op: "edit", index: 9, step: { wait: 1 } }), "Couldn't run `edit`: the test has no step 9.");
      assert.equal(await fail({ op: "remove", index: 3 }), "Couldn't run `remove`: the test has no step 3.");
      assert.match(await fail({ op: "edit", index: 0, step: { goTo: 5 } }), /^Couldn't run the step: it isn't valid\. /);
      assert.deepEqual(engine.calls.run, []);
    });

    it("puts a kept step at `at`, or at the end when no run is underway", async function () {
      opening(1);
      assert.equal((await ok({ op: "do", step: { wait: 1 }, at: 1 })).index, 1);
      assert.equal((await ok({ op: "do", step: { wait: 2 } })).index, 5);
      assert.equal(await fail({ op: "do", step: { wait: 3 }, at: 9 }), "Couldn't run `do`: the test has no step 9.");
      assert.deepEqual((await stepsOf())[1].steps.map((s) => s.wait), [undefined, 1, undefined, undefined, 10, 2]);
    });

    it("starts an app without keeping the step with \"add\":false", async function () {
      opening(1);
      assert.deepEqual(await ok({ op: "start", surface: { app: "calc.exe" }, add: false }), { name: "calc" });
      assert.equal((await stepsOf())[1].steps.length, 4);
    });

    it("keeps steps added to one test when another is chosen", async function () {
      opening(0);
      await ok({ op: "do", step: { wait: 5 } });
      assert.deepEqual(await ok({ op: "use", test: "cart" }), { steps: SPEC().tests[1].steps });
      assert.deepEqual((await stepsOf())[0].steps.at(-1), { wait: 5 });
    });

    it("saves the whole spec over the opened file, keeping every other test and field, and counts new steps", async function () {
      opening(1);
      await ok({ op: "run", to: 2 });
      await ok({ op: "do", step: { find: "Order" } });
      await ok({ op: "use", test: "login" });
      await ok({ op: "do", step: { wait: 5 } });
      assert.deepEqual(await ok({ op: "save" }), { output: input, steps: 9, added: 2, variables: [] });
      const saved = JSON.parse(fs.readFileSync(input, "utf8"));
      const want = SPEC();
      want.tests[0].steps.push({ wait: 5 });
      want.tests[1].steps.splice(2, 0, { find: "Order" });
      assert.deepEqual(saved, want);
      // Saving again rewrites it.
      assert.equal((await ok({ op: "save" })).added, 2);
    });

    it("writes YAML to a .yaml file", async function () {
      opening(2, { format: "yaml" });
      await ok({ op: "do", step: { wait: 5 } });
      assert.deepEqual(await ok({ op: "save" }), { output: input, steps: 8, added: 1, variables: [] });
      const YAML = (await import("yaml")).default;
      assert.deepEqual(YAML.parse(fs.readFileSync(input, "utf8")).tests[2].steps, [{ wait: 1 }, { wait: 5 }]);
    });

    it("won't overwrite another `--output` that exists", async function () {
      const out = path.join(dir, "other.spec.json");
      fs.writeFileSync(out, "theirs");
      opening(1, { out });
      assert.equal(await fail({ op: "save" }), `Couldn't save the recording: \`${out}\` already exists. Choose another file with \`--output\`.`);
      assert.equal(fs.readFileSync(out, "utf8"), "theirs");
    });

    it("never saves over an opened Arazzo document, and gives each step its test's index (ADR 01298)", async function () {
      opening(); // Sets `input`, a file that exists.
      fs.writeFileSync(input, "arazzo");
      session = createInspectSession({ engine, output: input, opened: { spec: SPEC(), format: "json", path: input, arazzo: true, test: 1 } });
      assert.equal(await fail({ op: "save" }), `Couldn't save the recording: \`${input}\` already exists. Choose another file with \`--output\`.`);
      assert.equal(fs.readFileSync(input, "utf8"), "arazzo");

      const { run } = engine;
      const indexes = [];
      engine.run = async (step, test) => (indexes.push(test), run(step));
      try {
        await ok({ op: "do", step: { wait: 1 } });
        await ok({ op: "seek", index: 0 });
        await ok({ op: "step" });
        // The Recorder window names the test it shows.
        await ok({ op: "do", step: { wait: 1 }, test: 2, add: false });
        assert.deepEqual(indexes, [1, 1, 2]);
      } finally {
        engine.run = run;
      }
    });

    it("counts every step as new without --input", async function () {
      await session.open("http://a/");
      await ok({ op: "do", step: { wait: 1 } });
      assert.deepEqual(await ok({ op: "save" }), { output, steps: 2, added: 2, variables: [] });
    });

    describe("with --app's surface already started", function () {
      // `--app calc` started `calc`; the opened test has its own startSurface steps.
      const openApp = async (steps, surface = { app: "calc" }) => {
        input = path.join(dir, "app.spec.json");
        const spec = { tests: [{ testId: "app", steps }] };
        session = createInspectSession({ engine, output: input, opened: { spec, format: "json", path: input, test: 0 } });
        await ok({ op: "start", surface, add: false });
      };
      const ranKinds = () => engine.calls.run.map((s) => Object.keys(s)[0]);

      it("counts a leading startSurface for the same app as already run", async function () {
        await openApp([{ startSurface: { app: "calc" } }, { find: "Drafts" }]);
        const { next, results } = await ok({ op: "steps" });
        assert.deepEqual([next, results], [1, { 0: "pass" }]);
        assert.deepEqual(session.ready(), { tests: [{ testId: "app", steps: 2 }], test: "app", next: 1, results: { 0: "pass" } });
        assert.equal((await ok({ op: "run" })).status, "done");
        assert.deepEqual(ranKinds(), ["find"]);
        assert.equal(engine.calls.start.length, 1);
        assert.deepEqual(session.alreadyOpen({ startSurface: { app: "calc" } }), true);
      });

      it("matches the same name, platform, and device; anything else runs", async function () {
        const same = { startSurface: { app: "calc", name: "calc", device: { platform: "android", name: "Pixel_8" } } };
        await openApp([same, { find: "Drafts" }], { app: "calc", device: { platform: "android", name: "Pixel_8" } });
        assert.equal(session.alreadyOpen(same), true);
        assert.equal(session.alreadyOpen({ startSurface: { app: "calc", device: { platform: "ios" } } }), false);
        assert.equal(session.alreadyOpen({ startSurface: { app: "calc", device: "Pixel_9" } }), false);
        assert.equal(session.alreadyOpen({ startSurface: { app: "calc", name: "second" } }), false);
        assert.equal(session.alreadyOpen({ startSurface: { app: "notes" } }), false);
        assert.equal(session.alreadyOpen({ goTo: "http://a/" }), false);
      });

      it("runs a startSurface for another app", async function () {
        await openApp([{ startSurface: { app: "notes", name: "notes" } }, { find: "Drafts" }]);
        assert.equal((await ok({ op: "steps" })).next, null);
        assert.deepEqual(session.ready(), { tests: [{ testId: "app", steps: 2 }], test: "app" });
        await ok({ op: "run" });
        assert.deepEqual(ranKinds(), ["startSurface", "find"]);
      });

      it("marks a matching opening step after a goTo passed when the run reaches it, and runs a later one", async function () {
        const start = { startSurface: { app: "calc" } };
        await openApp([{ goTo: "http://a/" }, start, { find: "Drafts" }, start]);
        assert.equal((await ok({ op: "steps" })).next, null);
        await ok({ op: "run", to: 3 });
        assert.deepEqual(ranKinds(), ["goTo", "find"]);
        assert.deepEqual((await ok({ op: "steps" })).results, { 0: "pass", 1: "pass", 2: "pass" });
        // Not an opening step: it runs, and fails as any second start of the surface would.
        await ok({ op: "step" });
        assert.deepEqual(ranKinds(), ["goTo", "find", "startSurface"]);
      });

      it("seeds a test chosen later with `use`", async function () {
        input = path.join(dir, "two.spec.json");
        const spec = { tests: [{ testId: "a", steps: [{ find: "Drafts" }] }, { testId: "b", steps: [{ startSurface: { app: "calc" } }, { find: "Drafts" }] }] };
        session = createInspectSession({ engine, output: input, opened: { spec, format: "json", path: input, test: null } });
        await ok({ op: "start", surface: { app: "calc" }, add: false });
        await ok({ op: "use", test: "b" });
        assert.deepEqual((await ok({ op: "steps" })).results, { 0: "pass" });
      });
    });
  });

  // ADR 01289: tabs and iframes over `--stdio`.
  describe("tabs and frames", function () {
    const node = (ref, role, id, bounds, extra = {}) => ({
      ref, role, name: id, text: role === "iframe" ? null : id, id, testId: null, bounds, children: [],
      locators: [{ kind: "id", locator: { elementId: id }, matches: 1 }], ...extra,
    });
    // Each document as describePage reads it: an iframe carries its `frame` selector and where its content starts.
    const DOCS = {
      undefined: () => [
        node("e1", "button", "top", { x: 0, y: 0, width: 50, height: 20 }),
        node("e2", "iframe", "checkout", { x: 10, y: 100, width: 300, height: 200 }, { inner: "#checkout", offset: { x: 12, y: 102 } }),
        node("e3", "iframe", "gone", { x: 0, y: 400, width: 10, height: 10 }, { inner: "#gone", offset: { x: 0, y: 400 } }),
      ],
      '"#checkout"': () => [
        node("e1", "button", "pay", { x: 0, y: 0, width: 40, height: 20 }),
        node("e2", "iframe", "inner", { x: 3, y: 28, width: 100, height: 50 }, { inner: "#inner", offset: { x: 5, y: 30 } }),
      ],
      '["#checkout","#inner"]': () => [node("e1", "button", "ok", { x: 1, y: 1, width: 10, height: 10 })],
    };
    const TABS = [
      { title: "Shop", url: "http://a/" },
      { title: "Receipt", url: "http://a/receipt.html?id=7#top" },
    ];
    let active;
    // The window a check runs in through `inTab`, when its target names one.
    let inWindow;
    beforeEach(async function () {
      active = 0;
      engine.calls.tabs = [];
      engine.execute = async (script, surface, frame, args) => {
        engine.calls.execute.push([script, surface, frame]);
        if (script.includes("document.title")) return [TABS[active].url, TABS[active].title];
        if (script.includes("location.href")) return TABS[active].url;
        // Whether two selectors find the same iframe: `iframe#checkout` is `#checkout`, as in a page.
        // The selectors come as arguments, never inside the script.
        if (script.includes("x === q(b)")) return args[0].replace(/^iframe#/, "#") === args[1];
        const doc = DOCS[JSON.stringify(frame)];
        if (!doc) throw new Error(`Couldn't find frame \`${frame}\`.`);
        return doc();
      };
      engine.find = async (criteria, surface, requested) => {
        engine.calls.find.push([criteria, surface, requested]);
        // `iframe#checkout` is another spelling of `#checkout`, as it is in a page, and so on.
        const frame = JSON.parse(JSON.stringify(requested ?? null).replace(/iframe#(checkout|inner)/g, "#$1")) ?? undefined;
        if (frame !== undefined && !DOCS[JSON.stringify(frame)]) throw new Error("Couldn't find frame `#nope` inside `#checkout`.");
        // Bounds are the frame's own, as the runner's find reports them there.
        if (/^(iframe)?#checkout$/.test(criteria.selector) && frame === undefined) return [{ x: 10, y: 100, width: 300, height: 200, role: "iframe" }];
        if (criteria.selector === "iframe#inner" && frame === "#checkout") return [{ x: 3, y: 28, width: 100, height: 50, role: "iframe" }];
        // A password field inside the frame only, and one on the page.
        if (criteria.elementId === "pw" && frame === "#checkout") return [{ x: 0, y: 0, width: 40, height: 20, role: "input", password: { id: "pw", name: "pw" } }];
        if (criteria.elementId === "pin" && frame === undefined) return [{ x: 0, y: 0, width: 40, height: 20, role: "input", password: { id: "pin", name: "pin" } }];
        // A password field in the second tab only, on the page and in its frame.
        if (criteria.elementId === "otp" && active === 1) return [{ x: 0, y: 0, width: 40, height: 20, role: "input", password: { id: "otp", name: "otp" } }];
        if (criteria.elementId === "pay" && frame === "#checkout") return [{ x: 0, y: 0, width: 40, height: 20, role: "button" }];
        if (criteria.elementId === "ok" && JSON.stringify(frame) === '["#checkout","#inner"]') return [{ x: 1, y: 1, width: 10, height: 10, role: "button" }];
        if (criteria.elementId === "top" && frame === undefined) return [{ x: 0, y: 0, width: 50, height: 20, role: "button" }];
        return [];
      };
      engine.tabs = async (surface) => {
        engine.calls.tabs.push(surface);
        return TABS.map((t, tab) => ({ tab, ...t, active: tab === active }));
      };
      engine.currentTab = async () => active;
      engine.tab = async (selector, surface) => {
        engine.calls.tabs.push([selector, surface]);
        const tab = typeof selector === "number" ? (selector < 0 ? TABS.length + selector : selector) : TABS.findIndex((t) => t.title === selector?.title);
        if (!TABS[tab]) return null;
        active = tab;
        return { tab, ...TABS[tab] };
      };
      engine.calls.inTab = [];
      engine.inTab = async (target, surface, fn) => {
        engine.calls.inTab.push([target, surface]);
        const selector = target.tab;
        const tab = typeof selector === "number" ? selector : TABS.findIndex((t) => t.title === selector?.title);
        if (!TABS[tab]) throw new Error("Couldn't find tab.");
        const was = [active, inWindow];
        active = tab;
        inWindow = target.window;
        try {
          return await fn();
        } finally {
          [active, inWindow] = was;
        }
      };
      const run = engine.run;
      // A step's `surface.tab` moves the runner's focus, as the runner's own steps do.
      engine.run = async (step) => {
        const tab = Object.values(step)[0]?.surface?.tab;
        if (typeof tab === "number") active = tab;
        return run(step);
      };
      await session.open("http://a/");
    });

    it("lists the browser's tabs, and makes one the tab reads use", async function () {
      assert.deepEqual(await ok({ op: "tabs" }), [
        { tab: 0, title: "Shop", url: "http://a/", active: true },
        { tab: 1, title: "Receipt", url: "http://a/receipt.html?id=7#top", active: false },
      ]);
      await ok({ op: "tree" });
      assert.deepEqual(await ok({ op: "tab", tab: -1 }), { tab: 1, title: "Receipt", url: "http://a/receipt.html?id=7#top" });
      assert.deepEqual(engine.calls.tabs.at(-1), [-1, "chrome"]);
      assert.equal(active, 1);
      // The view changed, so refs are stale.
      assert.equal(await fail({ op: "suggest", ref: "e1" }), "Couldn't find element `e1`: the screen changed. Call `tree` again.");
      assert.deepEqual(await ok({ op: "tab", tab: { title: "Shop" }, surface: "chrome" }), { tab: 0, title: "Shop", url: "http://a/" });
      // No step runs, and none is kept.
      assert.equal(engine.calls.run.length, 0);
      assert.deepEqual((await ok({ op: "steps" })).tests[0].steps, [{ goTo: "http://a/" }]);
    });

    it("drops refs when `tabs` leaves focus on another tab, and keeps them when it doesn't", async function () {
      const { driver, tabs } = engine;
      try {
        engine.driver = () => ({ getWindowHandle: async () => ["A", "B"][active] });
        await ok({ op: "tree" });
        await ok({ op: "tabs" });
        assert.equal((await ok({ op: "suggest", ref: "e1" })).locator !== undefined, true);
        // The focused tab closed while listing, and focus landed on another.
        active = 1;
        engine.tabs = async (surface) => {
          active = 0;
          return tabs(surface);
        };
        await ok({ op: "tabs" });
        assert.equal(await fail({ op: "suggest", ref: "e1" }), "Couldn't find element `e1`: the screen changed. Call `tree` again.");
        // Listing that fails after focus moved drops them too: the refs are tab B's.
        active = 1;
        await ok({ op: "tree" });
        engine.tabs = async () => {
          active = 0;
          throw new Error("Couldn't read the tab's title.");
        };
        await fail({ op: "tabs" });
        assert.equal(await fail({ op: "suggest", ref: "e1" }), "Couldn't find element `e1`: the screen changed. Call `tree` again.");
      } finally {
        Object.assign(engine, { driver, tabs });
      }
    });

    it("names the selector it couldn't match, and refuses tabs on an app", async function () {
      await ok({ op: "tree" });
      assert.equal(await fail({ op: "tab", tab: 7 }), "Couldn't find tab `7`. Send `tabs` to list them.");
      // Still on the same tab, so its refs still hold.
      assert.equal((await ok({ op: "suggest", ref: "e1" })).locator.elementId, "top");
      assert.equal(await fail({ op: "tab", tab: { title: "Nope" } }), 'Couldn\'t find tab `{"title":"Nope"}`. Send `tabs` to list them.');
      assert.equal(await fail({ op: "tab" }), "Couldn't run `tab`: give `tab`, a tab's index, name, `url`, or `title`.");
      await ok({ op: "start", surface: { app: "calc.exe" } });
      assert.equal(await fail({ op: "tabs" }), "Couldn't list tabs: `calc` isn't a browser.");
      assert.equal(await fail({ op: "tab", tab: 0 }), "Couldn't list tabs: `calc` isn't a browser.");
      assert.deepEqual((await ok({ op: "tabs", surface: "chrome" })).length, 2);
    });

    it("reads iframes into the tree, each node with its `frame`, bounds on the page, and refs in order", async function () {
      const tree = await ok({ op: "tree" });
      const brief = (n) => [n.ref, n.id, n.frame, n.bounds.x, n.bounds.y, n.children.map(brief)];
      assert.deepEqual(tree.map(brief), [
        ["e1", "top", undefined, 0, 0, []],
        ["e2", "checkout", undefined, 10, 100, [
          ["e3", "pay", "#checkout", 12, 102, []],
          ["e4", "inner", "#checkout", 15, 130, [["e5", "ok", ["#checkout", "#inner"], 18, 133, []]]],
        ]],
        // A frame it can't read shows as an empty iframe.
        ["e6", "gone", undefined, 0, 400, []],
      ]);
      assert.equal(tree[1].inner, undefined);
      assert.equal(tree[1].offset, undefined);
      assert.deepEqual(engine.calls.execute.slice(-3).map((c) => c[2]), ["#checkout", ["#checkout", "#inner"], "#gone"]);
      // An iframe is one level.
      assert.deepEqual((await ok({ op: "tree", depth: 2 }))[1].children.map((n) => n.children), [[], []]);
    });

    it("tells sibling iframes with the same bounds apart by which iframe a `frame` finds", async function () {
      const box = { x: 0, y: 0, width: 100, height: 50 };
      const button = { x: 1, y: 1, width: 5, height: 5 };
      const docs = {
        undefined: () => [
          node("e1", "iframe", "one", box, { inner: "#one", offset: { x: 0, y: 0 } }),
          node("e2", "iframe", "two", box, { inner: "#two", offset: { x: 0, y: 0 } }),
        ],
        '"#one"': () => [node("e1", "button", "a", button)],
        '"#two"': () => [node("e1", "button", "b", button)],
      };
      const { execute, find } = engine;
      try {
        // The page read (`return (describePage)();`) sees these documents; other scripts run as before.
        engine.execute = async (script, surface, frame, args) => {
          const doc = docs[JSON.stringify(frame)];
          return doc && script.endsWith(")();") ? doc() : execute(script, surface, frame, args);
        };
        engine.find = async (criteria, surface, frame) => {
          // Both iframes take the same rectangle.
          if (criteria.selector) return [{ ...box, role: "iframe" }];
          if (criteria.elementId === "b" && frame === "iframe#two") return [{ ...button, role: "button" }];
          return [];
        };
        const rows = (await ok({ op: "query", elementId: "b", frame: "iframe#two" })).map((m) => [m.element.id, m.element.frame]);
        assert.deepEqual(rows, [["b", "#two"]]);
      } finally {
        Object.assign(engine, { execute, find });
      }
    });

    it("queries inside a `frame` only, and names a frame it can't find as it was sent", async function () {
      const rows = async (request) => (await ok({ op: "query", ...request })).map((m) => [m.ref, m.element.frame]);
      assert.deepEqual(await rows({ elementId: "pay", frame: "#checkout" }), [["e3", "#checkout"]]);
      assert.deepEqual(engine.calls.find.at(-1), [{ elementId: "pay" }, "chrome", "#checkout"]);
      assert.deepEqual(await rows({ elementId: "ok", frame: ["#checkout", "#inner"] }), [["e5", ["#checkout", "#inner"]]]);
      // A `frame` spelled other than the tree's finds the same iframe, so it returns the same rows.
      assert.deepEqual(await rows({ elementId: "pay", frame: "iframe#checkout" }), [["e3", "#checkout"]]);
      assert.deepEqual(engine.calls.find.at(-1), [{ elementId: "pay" }, "chrome", "iframe#checkout"]);
      assert.deepEqual(await rows({ elementId: "ok", frame: ["iframe#checkout", "iframe#inner"] }), [["e5", ["#checkout", "#inner"]]]);
      assert.deepEqual(await rows({ elementId: "pay" }), []);
      assert.deepEqual(await rows({ elementId: "top" }), [["e1", undefined]]);
      assert.equal(await fail({ op: "query", elementId: "pay", frame: "#nope" }), "Couldn't find frame `#nope`.");
      assert.equal(await fail({ op: "query", elementId: "pay", frame: ["#checkout", "#nope"] }), 'Couldn\'t find frame `["#checkout","#nope"]`.');
      assert.equal(await fail({ op: "query", elementId: "pay", frame: 3 }), "Couldn't run `query`: `frame` takes a selector or a list of them.");
    });

    it("resolves a relative XPath `frame` to the tree's iframe, as the runner reads it", async function () {
      const relative = ".//iframe[@id='checkout']";
      const checkout = { id: "checkout" };
      // A page's lookups: `querySelector` throws on XPath, as a browser's does; `evaluate` finds it from `document`.
      const document = {
        querySelector: (s) => {
          if (/^\.\.?\//.test(s)) throw new SyntaxError(`'${s}' is not a valid selector.`);
          return s === "#checkout" ? checkout : null;
        },
        evaluate: (s, from) => ({ singleNodeValue: s === relative && from === document ? checkout : null }),
      };
      const { execute, find } = engine;
      try {
        // The identity script runs as written, against that page.
        engine.execute = async (script, surface, frame, args) => {
          if (!script.includes("x === q(b)")) return execute(script, surface, frame, args);
          engine.calls.execute.push([script, surface, frame]);
          return new Function("document", `return (function () { ${script} }).apply(null, arguments[1]);`)(document, args);
        };
        engine.find = async (criteria, surface, frame) => find(criteria, surface, frame === relative ? "#checkout" : frame);
        assert.deepEqual((await ok({ op: "query", elementId: "pay", frame: relative })).map((m) => [m.ref, m.element.frame]), [["e3", "#checkout"]]);
      } finally {
        Object.assign(engine, { execute, find });
      }
    });

    it("suggests locators and steps with the element's `frame`, and the tab's `surface` when there are tabs", async function () {
      await ok({ op: "tree" });
      let { locator, locators, groups } = await ok({ op: "suggest", ref: "e5" });
      const frame = ["#checkout", "#inner"];
      // With more than one tab, even the first is named, so a step can't replay in another.
      const first = { browser: "chrome", tab: 0 };
      assert.deepEqual(locator, { elementId: "ok", frame, surface: first });
      assert.deepEqual(locators[0].locator, { elementId: "ok", frame, surface: first });
      assert.equal(locators[0].matches, 1);
      assert.deepEqual(engine.calls.find.at(-1), [{ elementId: "ok" }, "chrome", frame]);
      const step = (id) => groups.flatMap((g) => g.actions).find((a) => a.id === id).step;
      assert.deepEqual(step("click"), { click: { elementId: "ok", frame, surface: first } });
      assert.deepEqual(step("goTo"), { goTo: { url: "http://a/", surface: first } });
      // In the second tab, steps name it by URL, without its query or hash.
      await ok({ op: "tab", tab: 1 });
      await ok({ op: "tree" });
      ({ locator, groups } = await ok({ op: "suggest", ref: "e1" }));
      const surface = { browser: "chrome", tab: { url: "http://a/receipt.html" } };
      assert.deepEqual(locator, { elementId: "top", surface });
      assert.deepEqual(step("click"), { click: { elementId: "top", surface } });
      assert.deepEqual(step("goTo"), { goTo: { url: "http://a/receipt.html?id=7#top", surface } });
      assert.deepEqual(step("screenshotPage"), { screenshot: { path: "page.png", surface } });
      assert.deepEqual(step("runBrowserScript"), { runBrowserScript: { script: "return document.title;", surface } });
      assert.equal(step("wait").surface, undefined);
    });

    it("adds the tab's `index` when another tab's URL contains this one's, as the runner matches URLs by substring", async function () {
      const url = TABS[0].url;
      TABS[0].url = "http://a/receipt.html/print";
      try {
        await ok({ op: "tab", tab: 1 });
        await ok({ op: "tree" });
        const { locator } = await ok({ op: "suggest", ref: "e1" });
        assert.deepEqual(locator.surface, { browser: "chrome", tab: { url: "http://a/receipt.html", index: 1 } });
      } finally {
        TABS[0].url = url;
      }
    });

    it("keeps refs when no tab matches, but drops them when a tab switch fails partway", async function () {
      await ok({ op: "tree" });
      const tab = engine.tab;
      try {
        engine.tab = async () => null;
        await fail({ op: "tab", tab: 99 });
        await ok({ op: "suggest", ref: "e1" });
        engine.tab = async () => {
          throw new Error("Couldn't read the tab's title.");
        };
        await fail({ op: "tab", tab: 1 });
        await fail({ op: "suggest", ref: "e1" });
      } finally {
        engine.tab = tab;
      }
    });

    it("adds the tab's `index` when another tab has the same URL without query or hash", async function () {
      const url = TABS[0].url;
      TABS[0].url = "http://a/receipt.html?id=1";
      try {
        await ok({ op: "tab", tab: 1 });
        await ok({ op: "tree" });
        const { locator } = await ok({ op: "suggest", ref: "e1" });
        assert.deepEqual(locator.surface, { browser: "chrome", tab: { url: "http://a/receipt.html", index: 1 } });
      } finally {
        TABS[0].url = url;
      }
    });

    it("types a variable, not the password, into a password field in a frame or another tab", async function () {
      const typed = async (extra) => (await ok({ op: "do", step: { type: { keys: "s3cret", elementId: "pw", ...extra } } })).variables;
      // The same URL in both tabs: only the tab tells the fields apart.
      const url = TABS[1].url;
      TABS[1].url = TABS[0].url;
      try {
        assert.deepEqual(await typed({ frame: "#checkout" }), ["PASSWORD"]);
        assert.deepEqual(engine.calls.find.find(([c]) => c.elementId === "pw"), [{ elementId: "pw" }, "chrome", "#checkout"]);
        assert.deepEqual(await typed({ elementId: "pin" }), ["PIN_PASSWORD"]);
        await ok({ op: "tab", tab: 1 });
        assert.deepEqual(await typed({ elementId: "pin" }), ["PIN_PASSWORD_2"]);
        await ok({ op: "tab", tab: 0 });
        // The same field again keeps its variable.
        assert.deepEqual(await typed({ frame: "#checkout" }), ["PASSWORD"]);
      } finally {
        TABS[1].url = url;
      }
      const { output: file } = await ok({ op: "save" });
      const saved = JSON.parse(fs.readFileSync(file, "utf8")).tests[0].steps;
      assert.deepEqual(saved[1], { type: { keys: "$PASSWORD", elementId: "pw", frame: "#checkout" } });
      assert.ok(!JSON.stringify(saved).includes("s3cret"));
    });

    it("checks a password field without leaving the tab the step types into", async function () {
      await ok({ op: "tab", tab: 1 });
      const tabs = engine.tabs;
      const ranIn = [];
      const run = engine.run;
      try {
        // Listing tabs switches windows: if the tab closed meanwhile, focus would land on the first tab.
        engine.tabs = async (surface) => {
          active = 0;
          return tabs(surface);
        };
        engine.run = async (step) => (ranIn.push(active), run(step));
        assert.deepEqual((await ok({ op: "do", step: { type: { keys: "s3cret", elementId: "pin" } } })).variables, ["PASSWORD"]);
      } finally {
        engine.tabs = tabs;
        engine.run = run;
      }
      assert.deepEqual(ranIn, [1]);
    });

    it("checks for a password field in the tab and frame a step's `surface.tab` picks", async function () {
      const typed = (extra) => ok({ op: "do", step: { type: { keys: "123456", elementId: "otp", ...extra } } });
      const second = { browser: "chrome", tab: 1 };
      // From the first tab, into the second tab's password field, in its frame.
      assert.deepEqual((await typed({ surface: second, frame: "#checkout" })).variables, ["PASSWORD"]);
      assert.deepEqual(engine.calls.inTab, [[{ tab: 1 }, "chrome"]]);
      assert.deepEqual(engine.calls.find.at(-1), [{ elementId: "otp" }, "chrome", "#checkout"]);
      // Without `surface`, the check reads the tab reads use now, without switching.
      assert.equal(active, 1);
      assert.deepEqual((await typed({})).variables, ["OTP_PASSWORD"]);
      assert.equal(engine.calls.inTab.length, 1);
      // A tab the check can't find isn't safe: the step doesn't run.
      const ran = engine.calls.run.length;
      assert.equal(
        await fail({ op: "do", step: { type: { keys: "123456", elementId: "otp", surface: { browser: "chrome", tab: { title: "Nope" } } } } }),
        "Couldn't check the field for a password in the step's tab, so the step wasn't run."
      );
      assert.equal(engine.calls.run.length, ran);
      const { output: file } = await ok({ op: "save" });
      assert.ok(!fs.readFileSync(file, "utf8").includes("123456"));
    });

    it("refuses an elementText.semanticMatch field in another tab with its own reason (ADR 01314)", async function () {
      const surface = { browser: "chrome", tab: 1 };
      assert.equal(
        await fail({ op: "do", step: { type: { keys: "x", selector: "input", elementText: { semanticMatch: "Asks for a name." }, surface } } }),
        "Couldn't run the step: the inspector can't check a field it would find by `elementText.semanticMatch` for a password."
      );
      assert.equal(engine.calls.inTab.length, 0);
      assert.equal(engine.calls.run.length, 0);
    });

    it("checks for a password field in the window and tab a step's `surface` picks, as the runner resolves them", async function () {
      const { find } = engine;
      try {
        // A plain `#pin` in the first window, and a password `#pin` in the window named `checkout`.
        engine.find = async (criteria, surface, frame) =>
          criteria.elementId === "pin" ? [{ x: 0, y: 0, width: 40, height: 20, role: "input", ...(inWindow === "checkout" ? { password: { id: "pin", name: "pin" } } : {}) }] : find(criteria, surface, frame);
        const surface = { browser: "chrome", window: "checkout", tab: 0 };
        assert.deepEqual((await ok({ op: "do", step: { type: { keys: "4321", elementId: "pin", surface } } })).variables, ["PASSWORD"]);
        assert.deepEqual(engine.calls.inTab[0], [{ window: "checkout", tab: 0 }, "chrome"]);
      } finally {
        engine.find = find;
      }
      const { output: file } = await ok({ op: "save" });
      assert.ok(!fs.readFileSync(file, "utf8").includes("4321"));
    });

    it("refuses a `frame` it can't match to a frame in `tree`", async function () {
      const { find } = engine;
      try {
        // The runner's find reads `aria/` selectors; the identity check doesn't.
        engine.find = async (criteria, surface, frame) => find(criteria, surface, frame === "aria/Checkout" ? "#checkout" : frame);
        assert.equal(
          await fail({ op: "query", elementId: "pay", frame: "aria/Checkout" }),
          "Couldn't match `frame` `aria/Checkout` to a frame in `tree`. Use the frame as `tree` shows it."
        );
      } finally {
        engine.find = find;
      }
    });

    it("refuses a suggestion when focus moves to another tab while it reads", async function () {
      const { driver, tabs } = engine;
      try {
        engine.driver = () => ({ getWindowHandle: async () => ["A", "B"][active] });
        await ok({ op: "tree" });
        // Listing tabs lands focus elsewhere: the focused tab closed meanwhile.
        engine.tabs = async (surface) => {
          const list = await tabs(surface);
          active = 1;
          return list;
        };
        assert.equal(await fail({ op: "suggest", ref: "e1" }), "Couldn't find element `e1`: the screen changed. Call `tree` again.");
        engine.tabs = tabs;
        // Its refs are gone too.
        assert.equal(await fail({ op: "suggest", ref: "e1" }), "Couldn't find element `e1`: the screen changed. Call `tree` again.");
      } finally {
        Object.assign(engine, { driver, tabs });
      }
    });

    it("fails a suggestion when listing tabs fails, and drops refs when focus moved meanwhile", async function () {
      const { driver, tabs } = engine;
      try {
        engine.driver = () => ({ getWindowHandle: async () => ["A", "B"][active] });
        await ok({ op: "tree" });
        // A failed listing can't say which tab the steps belong in: no suggestion without `surface`.
        engine.tabs = async () => {
          throw new Error("Couldn't read the tab's title.");
        };
        assert.equal(await fail({ op: "suggest", ref: "e1" }), "Couldn't read the tab's title.");
        // Focus stayed, so refs still hold.
        engine.tabs = tabs;
        assert.equal((await ok({ op: "suggest", ref: "e1" })).locator.elementId, "top");
        // A listing that fails after moving focus drops them.
        engine.tabs = async () => {
          active = 1;
          throw new Error("Couldn't read the tab's title.");
        };
        assert.equal(await fail({ op: "suggest", ref: "e1" }), "Couldn't read the tab's title.");
        engine.tabs = tabs;
        assert.equal(await fail({ op: "suggest", ref: "e1" }), "Couldn't find element `e1`: the screen changed. Call `tree` again.");
      } finally {
        Object.assign(engine, { driver, tabs });
      }
    });

    it("leaves out the page when the tab a step moved to is gone, and reads tab and page from the same tab", async function () {
      const { tabs, currentTab } = engine;
      try {
        // Listing switches windows and lands elsewhere; the reply must not.
        engine.tabs = async (surface) => {
          const list = await tabs(surface);
          active = 0;
          return list.map((t) => ({ ...t, active: t.tab === 0 }));
        };
        const step = { find: { elementId: "top", surface: { browser: "chrome", tab: 1 } } };
        assert.deepEqual(await ok({ op: "do", step, add: false }), {
          status: "PASS",
          url: "http://a/receipt.html?id=7#top",
          title: "Receipt",
          tab: 1,
        });
        // The tab closed: no index, and no page from before.
        engine.currentTab = async () => -1;
        assert.deepEqual(await ok({ op: "do", step, add: false }), { status: "PASS" });
        // A lookup that fails can't vouch for the page read before it either.
        engine.currentTab = async () => {
          throw new Error("no such window");
        };
        assert.deepEqual(await ok({ op: "do", step, add: false }), { status: "PASS" });
      } finally {
        Object.assign(engine, { tabs, currentTab });
      }
    });

    it("follows a step's `surface.tab`, and says which tab it's in", async function () {
      assert.deepEqual(await ok({ op: "do", step: { find: { elementId: "top", surface: { browser: "chrome", tab: 1 } } } }), {
        status: "PASS",
        index: 1,
        url: "http://a/receipt.html?id=7#top",
        title: "Receipt",
        tab: 1,
      });
      assert.deepEqual(await ok({ op: "do", step: { wait: 1 }, add: false }), {
        status: "PASS",
        url: "http://a/receipt.html?id=7#top",
        title: "Receipt",
      });
      assert.deepEqual(await ok({ op: "do", step: { find: { elementId: "top", surface: { browser: "chrome", tab: 0 } } }, add: false }), {
        status: "PASS",
        url: "http://a/",
        title: "Shop",
        tab: 0,
      });
    });
  });

  it("passes the engine's message through when there's no surface", async function () {
    engine.pageSource = async () => {
      throw new Error("Couldn't find a surface: start one first.");
    };
    engine.surfaces = () => [];
    assert.equal(await fail({ op: "tree" }), "Couldn't find a surface: start one first.");
  });

  it("closes the engine once", async function () {
    assert.deepEqual(await ok({ op: "close" }), {});
    assert.equal(engine.calls.closed, 1);
  });
});
