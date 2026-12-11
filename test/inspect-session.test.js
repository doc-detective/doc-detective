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
    assert.deepEqual(await ok({ op: "save" }), { output, steps: 7, variables: ["PASSWORD", "CONFIRM_PASSWORD", "PIN_PASSWORD"] });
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
    assert.deepEqual(await ok({ op: "save" }), { output, steps: 1, variables: [] });
    assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")).tests[0].steps, [{ goTo: "http://a/" }]);
    const spec = { tests: [{ steps: [{ goTo: "http://b/" }, { wait: 5 }] }] };
    assert.deepEqual(await ok({ op: "save", spec }), { output, steps: 2, variables: [] });
    assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")), spec);
    assert.match(await fail({ op: "save", spec: { tests: [{ steps: [{ goTo: 5 }] }] } }), /^Couldn't save: the test isn't valid\. /);
  });

  it("won't overwrite an `--output` that appeared after it started, but rewrites its own save", async function () {
    await session.open("http://a/");
    fs.writeFileSync(output, "theirs");
    assert.equal(
      await fail({ op: "save" }),
      `Couldn't save the inspection: \`${output}\` already exists. Choose another file with \`--output\`.`
    );
    assert.equal(fs.readFileSync(output, "utf8"), "theirs");
    fs.rmSync(output);
    assert.deepEqual(await ok({ op: "save" }), { output, steps: 1, variables: [] });
    assert.deepEqual(await ok({ op: "save" }), { output, steps: 1, variables: [] });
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
      assert.deepEqual(await ok({ op: "save" }), { output, steps: 1, variables: [] });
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
      "Couldn't run `dance`: it isn't an operation. Use `start`, `tree`, `query`, `screenshot`, `suggest`, `do`, `steps`, `save`, or `close`."
    );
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
