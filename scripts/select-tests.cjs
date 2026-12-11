#!/usr/bin/env node
// Picks the mocha test files a pull request can affect (ADR 01269), so the PR
// gate runs those instead of the whole suite. The release gate always runs the
// whole suite; this only shortens pull requests.
//
// Tests import the BUILT tree (`../dist/...`), so the import graph is read from
// dist/ after `build:ci`, and a changed `src/x.ts` is followed as `dist/x.js`.
//
// When unsure, run everything: any changed path that isn't `src/**/*.ts` or
// `test/*.test.js` (schemas, JSON, src/common, helpers, servers, fixtures,
// workflows, scripts, package files), a source with no built file, or a change
// that reaches test/hooks.js, which every mocha process loads.
//
// ponytail: specifiers come from regexes, not a parser. A computed specifier
// or a file read by path is invisible; the fallbacks above and the release
// run's full suite bound the cost. Swap in a real parser if a miss ever ships.
//
// Usage: CHANGED_FILES="<newline list>" node scripts/select-tests.cjs
// Prints `ALL`, or the selected test files one per line.

const fs = require("fs");
const path = require("path");

const SPECIFIER_PATTERNS = [
  /\b(?:import|export)\s[^'"`;]*?\bfrom\s*(['"`])([^'"`]+)\1/g,
  /\bimport\s*(['"`])([^'"`]+)\1/g,
  /\b(?:import|require)\s*\(\s*(['"`])([^'"`$]+)\1\s*\)/g,
  // Any string naming a .js file: catches spawned workers and path.join(__dirname, ...).
  /(['"`])((?:\.{1,2}\/)?[\w@./-]+\.[cm]?js)\1/g,
];

/** @param {string} source @returns {string[]} */
function scanImports(source) {
  const found = new Set();
  for (const re of SPECIFIER_PATTERNS) for (const m of String(source).matchAll(re)) found.add(m[2]);
  return [...found];
}

/**
 * @param {Record<string, string>} sources - repo-relative posix path → source
 * @returns {Map<string, Set<string>>} file → files it reaches directly
 */
function buildGraph(sources) {
  const files = new Set(Object.keys(sources));
  const graph = new Map();
  for (const [file, source] of Object.entries(sources)) {
    const deps = new Set();
    for (const spec of scanImports(source)) {
      if (spec.startsWith("node:") || spec.startsWith("/")) continue;
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), spec));
      if (target !== file && files.has(target)) deps.add(target);
    }
    graph.set(file, deps);
  }
  return graph;
}

const BUILT_BIN = [
  /bin\/doc-detective/,
  /["'`]bin["'`]\s*,\s*["'`]doc-detective/,
  /["'`]dist\/[\w/.-]*\.[cm]?js["'`]/,
  /["'`]dist["'`]\s*,/,
];

/** Whether a test runs the CLI or a built file by path, out of the import graph's sight. */
function isBuiltBinTest(source) {
  return BUILT_BIN.some((re) => re.test(String(source)));
}

const norm = (f) => String(f || "").trim().replace(/\\/g, "/");

/**
 * @param {{changed: string[], graph: Map<string, Set<string>>, tests: string[], builtBin: string[]}} input
 * @returns {string[] | null} the selected test files, or null for "run every test"
 */
function selectTests({ changed, graph, tests, builtBin }) {
  const files = Array.isArray(changed) ? changed.map(norm).filter(Boolean) : [];
  if (files.length === 0) return null;
  const testSet = new Set(tests);
  const picked = new Set();
  const start = [];
  let srcChanged = false;
  for (const f of files) {
    if (/^test\/[^/]+\.test\.js$/.test(f)) {
      if (testSet.has(f)) picked.add(f);
    } else if (/^src\/(?!common\/).+(?<!\.d)\.ts$/.test(f)) {
      const built = f.replace(/^src\//, "dist/").replace(/\.ts$/, ".js");
      if (!graph.has(built)) return null;
      start.push(built);
      srcChanged = true;
    } else {
      return null;
    }
  }
  const importers = new Map();
  for (const [file, deps] of graph)
    for (const dep of deps) {
      if (!importers.has(dep)) importers.set(dep, new Set());
      importers.get(dep).add(file);
    }
  const seen = new Set(start);
  const queue = [...start];
  while (queue.length > 0) {
    const file = queue.pop();
    if (file === "test/hooks.js") return null;
    if (testSet.has(file)) picked.add(file);
    for (const next of importers.get(file) || [])
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
  }
  if (srcChanged) for (const t of builtBin) if (testSet.has(t)) picked.add(t);
  return [...picked].sort();
}

function walk(dir, recursive) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { recursive, withFileTypes: false })
    .map((f) => path.join(dir, String(f)))
    .filter((f) => /\.[cm]?js$/.test(f) && fs.statSync(f).isFile());
}

function main() {
  const root = process.cwd();
  const rel = (f) => path.relative(root, f).replace(/\\/g, "/");
  const files = [
    ...walk(path.join(root, "dist"), true),
    ...walk(path.join(root, "test"), false),
    ...walk(path.join(root, "test", "server"), true),
  ];
  const sources = Object.fromEntries(files.map((f) => [rel(f), fs.readFileSync(f, "utf8")]));
  const tests = Object.keys(sources).filter((f) => /^test\/[^/]+\.test\.js$/.test(f));
  const builtBin = tests.filter((t) => isBuiltBinTest(sources[t]));
  const changed = String(process.env.CHANGED_FILES || "").split(/\r?\n/);
  const selected = selectTests({ changed, graph: buildGraph(sources), tests, builtBin });
  process.stdout.write(selected === null ? "ALL\n" : selected.join("\n") + "\n");
  console.error(
    selected === null
      ? `select-tests: running all ${tests.length} test files`
      : `select-tests: ${selected.length} of ${tests.length} test files`
  );
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(`select-tests: couldn't select tests, running all: ${error.message}`);
    process.stdout.write("ALL\n");
  }
}

module.exports = { scanImports, buildGraph, isBuiltBinTest, selectTests };
