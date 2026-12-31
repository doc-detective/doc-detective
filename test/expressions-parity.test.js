// The widget interprets expressions; the CLI and `inspect` compile them (ADR
// 01303). Both must give the same result for the syntax the docs describe, so a
// procedure that passes in CI passes on the page.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";
import { evaluateAssertion, resolveExpressionOrThrow } from "../dist/core/expressions.js";
import { nodeHost } from "../dist/core/nodeHost.js";
import { getHost, setHost } from "../dist/core/portable/host.js";
import { interpretExpression } from "../dist/core/portable/interpretExpression.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const compile = nodeHost.compileExpression;
const logs = [];
const browser = { name: "browser", env: {}, http: async () => ({}), log: (level, message) => logs.push(`${level}: ${message}`) };

// Runs `fn` with each host in turn.
async function inEach(fn) {
  const previous = getHost();
  const results = [];
  try {
    for (const host of [{ ...nodeHost, log() {} }, browser]) {
      setHost(host);
      try {
        results.push({ value: await fn() });
      } catch (error) {
        results.push({ error: error.message });
      }
    }
  } finally {
    setHost(previous);
  }
  return results;
}

/** Every expression the fixtures and the docs' examples use, with whether it's a condition. */
function expressionsInRepo() {
  const found = new Map();
  const add = (text, condition) => typeof text === "string" && found.set(`${condition}${text}`, { text, condition });
  const walk = (node) => {
    if (typeof node === "string") for (const [, text] of node.matchAll(/\{\{([^{}]+)\}\}/g)) add(text.trim(), false);
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(walk);
    for (const [key, value] of Object.entries(node)) {
      if (key === "if" || key === "assertions") [value].flat().forEach((text) => add(text, true));
      else if (key === "variables" && value) Object.values(value).forEach((text) => add(text, false));
      walk(value);
    }
  };
  const read = (text, json) => {
    try {
      walk(json ? JSON.parse(text) : YAML.parse(text));
    } catch {
      // Not a spec, or a snippet that isn't whole.
    }
  };
  for (const dir of ["test/core-artifacts", "test/server/public", "docs/fern/pages"]) {
    for (const entry of fs.readdirSync(path.join(root, dir), { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !/\.(json|ya?ml|mdx?|html)$/.test(entry.name)) continue;
      const text = fs.readFileSync(path.join(entry.parentPath, entry.name), "utf8");
      if (/\.(json|ya?ml)$/.test(entry.name)) read(text, entry.name.endsWith(".json"));
      for (const [, language, code] of text.matchAll(/```(json|ya?ml)[^\n]*\n([\s\S]*?)```/g)) read(code, language === "json");
      for (const [, spec] of text.matchAll(/<script type="application\/json">([\s\S]*?)<\/script>/g)) read(spec, true);
      for (const [, statement] of text.matchAll(/(?:step|test)\s+(\{.*\})\s*\*\/\}/g)) read(statement, true);
    }
  }
  return [...found.values()];
}

// A context where every `$$path` in `text` is `value`.
function contextFor(text, value) {
  const context = { env: {} };
  for (const [, reference] of text.matchAll(/\$\$([\w.[\]\-~]+)/g)) {
    const keys = reference.split(/[.[\]]+/).filter(Boolean);
    let at = context;
    keys.forEach((key, i) => {
      if (typeof at !== "object" || at === null) return;
      at[key] = i === keys.length - 1 ? value : (at[key] ?? (/^\d+$/.test(keys[i + 1]) ? [] : {}));
      at = at[key];
    });
  }
  return context;
}

describe("expression parity between the CLI and the widget", function () {
  this.timeout(120000);

  const SAMPLES = ["abc", "v24.1 O'Re\"il\\ly\nline\u2028", "5", "007", "true", "", 5, 0, -1.5, true, false, null, { a: 1, "b-c": "x" }, [1, "a", null]];

  it("gives every expression in the fixtures and docs the same result", async function () {
    const expressions = expressionsInRepo().filter(({ text }) => !/totp\(|\bMath\./.test(text)); // A time-based code, and a call the widget refuses by design.
    assert.ok(expressions.length > 100, `only ${expressions.length} expressions found`);
    const seen = new Set();
    for (const { text, condition } of expressions) {
      const plain = text.replace(/(?<!\$)\$([A-Za-z_]\w*)/g, "$$$$env.$1");
      for (const sample of SAMPLES) {
        const context = contextFor(plain, sample);
        const [cli, widget] = await inEach(() => (condition ? evaluateAssertion(plain, context) : resolveExpressionOrThrow({ expression: plain, context })));
        // One only the widget refuses: the CLI's answer is then no value either.
        if (widget.error && !cli.error) assert.equal(cli.value, undefined, `${text} with ${JSON.stringify(sample)}: ${widget.error}`);
        else assert.deepEqual(widget, cli, `${text} with ${JSON.stringify(sample)}`);
        seen.add(JSON.stringify(cli));
      }
    }
    assert.ok(seen.size > 20, "the results barely vary");
  });

  const scope = { outputs: { n: 5, s: "abc", list: [1, "2"], none: null }, contains: (a, b) => String(a).includes(b), oneOf: (a, list) => list.includes(a) };
  const run = (make, source) => {
    try {
      return { value: make(Object.keys(scope), source)(...Object.values(scope)) };
    } catch {
      return { error: true };
    }
  };
  const same = (source) => assert.deepEqual(run(interpretExpression, source), run(compile, source), source);

  it("gives generated expressions over the whole syntax the same result", function () {
    let seed = 1303;
    const rnd = (n) => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) % n;
    };
    const pick = (list) => list[rnd(list.length)];
    const leaf = () => pick(["1", "0", "-2", "3.5", "1e3", "0x1F", "010", '"a"', "'b'", '"5"', '""', "true", "false", "null", "undefined", "NaN", "[1, 2,]", "[]", '{"a": 1, "b": [1]}', "outputs.n", "outputs.s.length", "outputs.list[0]", 'outputs["s"]', "outputs.missing", "outputs.none"]);
    const operators = ["==", "!=", "<", ">", "<=", ">=", "===", "!==", "&&", "||", "+", "-", "*", "/", "%"];
    const build = (depth) =>
      depth <= 0
        ? leaf()
        : pick([leaf, () => `${build(depth - 1)} ${pick(operators)} ${build(depth - 1)}`, () => `(${build(depth - 1)})`, () => `!${leaf()}`, () => `(${build(depth - 1)}) ? ${leaf()} : ${leaf()}`, () => `contains(${leaf()}, "a")`, () => `oneOf(${build(depth - 1)}, [${leaf()}, ${leaf()}])`])();
    for (let i = 0; i < 20000; i++) same(build(3));
  });

  it("reads strings and numbers as JavaScript does", function () {
    for (const source of [
      String.raw`"\u0041\x42\u{1F600}\n\d\'\\\0"`, String.raw`"\1\12\477"`, String.raw`"C:\users"`, String.raw`"\xZZ"`, '"a\\\nb"', '"a\nb"', '"open', "'it\\'s'",
      "010 == 8", "007 == 7", "089", "010.5", "08.5", "5.", ".5", "5.length", "5px", "0x", "1e", "1e+2", "-0 === 0",
      "outputs.none.x", "outputs.n == 5 && !(outputs.list.length > 5)", "outputs.n.x", "1--1", "--1", "- -1", "1 +", "", "()", "a b", "\n1", "1 ==\n1", "outputs.list[1] === '2'",
      "true || nothing", "false && nothing", "outputs.s ? 1 : nothing", "1 == 1 || in", "outputs.n == 5 || in [201]", "1 || return", '{"__proto__": {"a": 1}}.b', '{"__proto__": 5}',
    ]) same(source);
  });

  describe("JavaScript the widget doesn't run", function () {
    const context = { outputs: { n: 5, s: "abc", list: [1, 2], o: { a: 1 } } };
    const available = (name) => `\`${name}\` isn't available in the browser host.`;
    const readable = (token) => `the browser host can't read \`${token}\` in an expression.`;
    for (const [text, reason] of [
      ["Math.max(outputs.n, 9) == 9", available(".max()")],
      ["outputs.s.startsWith('abc') == true", available(".startsWith()")],
      ["outputs.list.includes(2) == true", available(".includes()")],
      ["process.platform != 'x'", available("process")],
      ["parseInt('5px') == 5", available("parseInt()")],
      ["typeof outputs.n == 'number'", readable("typeof")],
      ["new Date() > 5", readable("new")],
      ["(x=>x)(outputs.n) == 5", readable("=>")],
      ["/abc/.test(outputs.s) == true", readable("/")],
      ["`${outputs.n}` == '5'", readable("`")],
      ["outputs.zz?.a == null", readable("?.")],
      ["(outputs.zz ?? 1) == 1", readable("??")],
      ["outputs.n ** 2 == 25", readable("**")],
      ["('a' in outputs.o) == true", readable("in")],
    ]) {
      it(`names what it can't run in ${text}`, async function () {
        logs.length = 0;
        const [cli, widget] = await inEach(() => evaluateAssertion(text, context));
        assert.deepEqual([cli.value, widget.value], [true, false]);
        assert.deepEqual(logs, [`error: Error: Couldn't evaluate \`${text}\`: ${reason}`]);
      });
    }

    it("shows a variable as its author wrote it, and not its value", async function () {
      logs.length = 0;
      await inEach(() => evaluateAssertion("$$env.TOKEN.startsWith('x') == true", { env: { TOKEN: "hunter2" } }));
      await inEach(() => evaluateAssertion("Math.max($$env.N, 1) == 1", { env: { N: "1" } }));
      assert.equal(logs.length, 2);
      assert.ok(logs[1].includes("`Math.max($N, 1) == 1`"), logs[1]);
      assert.ok(!logs.join().includes("hunter2"), logs.join());
    });

    it("says when an expression ends early, or has a value out of place, without showing the value", function () {
      const previous = getHost();
      setHost(browser);
      try {
        assert.throws(() => interpretExpression([], "(1"), { message: "the expression ends early." });
        assert.throws(() => interpretExpression([], '1 "secret"'), { message: "the expression has a string out of place." });
        assert.throws(() => interpretExpression([], "1 4242"), { message: "the expression has a number out of place." });
      } finally {
        setHost(previous);
      }
    });

    it("never shows part of a substituted value", function () {
      const previous = getHost();
      setHost(browser);
      try {
        for (const source of ["totp(9fK3abcdefghijklmnop)", "totp(jbsw y3dp ehpk 3pxp)", 'contains("!("hunter2-secret"", "x")', "hunter2", "hunter2()", "outputs.hunter2()", "#hunter2", "@hunter2", "1 hunter2", "5.hunter2", "{hunter2}", "012.5hunter2"]) {
          assert.throws(
            () => interpretExpression(["outputs", "totp", "contains"], source)({}, String, String),
            (error) => /out of place|isn't available|can't read|ends early/.test(error.message) && !/9fK|jbsw|y3dp|3pxp|hunter|secret|012/.test(error.message),
            source
          );
        }
      } finally {
        setHost(previous);
      }
    });

    it("reads a long run of digits without stalling", function () {
      const started = performance.now();
      assert.throws(() => interpretExpression([], `contains(${"1".repeat(200000)}x)`));
      assert.ok(performance.now() - started < 2000);
    });

    it("can't reach a constructor", function () {
      const read = (source) => interpretExpression(Object.keys(scope), source)(...Object.values(scope));
      assert.throws(() => read('outputs["constructor"]'), /`\.constructor` isn't available/);
      assert.throws(() => read('"".__proto__'), /isn't available/);
      assert.throws(() => read("outputs.s.trim == undefined"), /`\.trim` isn't available/);
      assert.throws(() => read('outputs["constructor"]("x")'));
    });

    it("makes a `{{...}}` condition it can't run false, not true", async function () {
      for (const text of ['{{jq(1, ".") + Math.PI}}', '{{extract($$outputs.s, "q") ?? true}}', 'x {{jq(1, ".") + Math.PI}}']) {
        logs.length = 0;
        const [, widget] = await inEach(() => evaluateAssertion(text, context));
        assert.deepEqual(widget, { value: false }, text);
        assert.ok(logs[0]?.startsWith(`error: Error: Couldn't evaluate \`${text}\`: `), logs.join());
      }
    });

    it("makes a `{{...}}` condition false when its `jq()` fails, as the widget's does", async function () {
      const [, widget] = await inEach(() => evaluateAssertion('{{jq(1, "@@@bad")}}', context));
      assert.deepEqual(widget, { value: false });
    });

    it("throws for `variables`, and keeps `{{...}}` as written", async function () {
      const text = 'jq(1, ".") + Math.PI';
      const [, variable] = await inEach(() => resolveExpressionOrThrow({ expression: text, context }));
      assert.deepEqual(variable, { error: available("Math") });
      logs.length = 0;
      const [, embedded] = await inEach(() => resolveExpressionOrThrow({ expression: `a {{${text}}} b`, context }));
      assert.deepEqual(embedded, { value: `a {{${text}}} b` });
      assert.deepEqual(logs, [`warning: Warning: Couldn't evaluate embedded expression \`${text}\`; preserving it verbatim: ${available("Math")}`]);
    });
  });
});
