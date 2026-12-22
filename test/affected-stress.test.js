// Stress test for affected-test selection (ADR 01295): random edits to a real
// git repository, checked against what each spec's citations and files hold.
// The one promise that matters is that no spec is skipped when code it cites,
// or a file it reads, changed.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { findChanges, loadCitations, selectAffected } from "../dist/core/affected.js";
import { freezeAllowanceMs } from "./freeze-allowance.js";

// mulberry32: the same seed gives the same run on every machine.
function random(seed) {
  const next = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (low, high) => low + Math.floor(next() * (high - low + 1));
  return { int, pick: (list) => list[int(0, list.length - 1)], chance: (p) => next() < p };
}

const SEED = Number(process.env.AFFECTED_STRESS_SEED ?? 1295);
const ROUNDS = Number(process.env.AFFECTED_STRESS_ROUNDS ?? 20);
const SOURCES = 40;
const LINES = 60;
const SPECS = 300;

// Steps that read `file`, one per kind of dependency.
const READS = [
  (file) => ({ upload: { selector: "#f", path: [file] } }),
  (file) => ({ runShell: { command: "x", path: file } }),
  (file) => ({ screenshot: { path: file } }),
  (file) => ({ loadVariables: file }),
  (file) => ({ checkFile: { path: path.join(path.dirname(file), "@(" + path.basename(file) + "|never)") } }),
  (file) => ({ record: { path: "v.mp4", checkpoints: { directory: path.dirname(file) } } }),
  (file) => ({ startSurface: { app: "com.x.y", install: file } }),
];

describe("affected: stress (ADR 01295)", function () {
  this.timeout(300000);
  let dir;
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  const read = (file) => (fs.existsSync(path.join(dir, file)) ? fs.readFileSync(path.join(dir, file), "utf8") : null);
  const start = () => {
    git("init", "-q", "-b", "main");
    for (const [key, value] of [["user.email", "t@example.com"], ["user.name", "t"], ["commit.gpgsign", "false"], ["core.autocrlf", "false"]]) git("config", key, value);
    git("add", "-A");
    git("commit", "-q", "-m", "base");
  };

  beforeEach(function () {
    dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "dd-affected-stress-")));
  });
  afterEach(function () {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("never skips a spec whose cited lines or files changed, and skips the untouched ones", async function () {
    const { int, pick, chance } = random(SEED);
    // Awkward names too: git quotes or escapes some of these in a diff.
    const sources = Array.from({ length: SOURCES }, (_, i) => `src/${["plain", "with space", "ünï", "a/b"][i % 4]}${i}.ts`);
    const base = new Map(sources.map((file, i) => [file, Array.from({ length: LINES }, (_, n) => `file ${i} line ${n + 1}`)]));
    for (const [file, lines] of base) write(file, lines.join("\n") + "\n");

    // Each spec cites one to three sources, and some also read a data file.
    const manifest = {};
    const specs = Array.from({ length: SPECS }, (_, i) => {
      const citations = Array.from({ length: int(1, 3) }, () => {
        const from = int(1, LINES);
        const to = Math.min(LINES, from + int(0, 12));
        return { file: pick(sources), range: chance(0.1) ? null : [from, to] };
      });
      const entries = citations.map(({ file, range }) => ({
        source: {
          file,
          ...(range && {
            lines: range[0] === range[1] ? range[0] : `${range[0]}-${range[1]}`,
            integrity: `sha256-${createHash("sha256").update(base.get(file).slice(range[0] - 1, range[1]).join("\n")).digest("hex")}`,
          }),
        },
      }));
      const page = `docs/p${i}.md`;
      // Half keep citations in frontmatter, half in the manifest.
      if (i % 2) manifest[page] = { citations: entries };
      write(page, i % 2 ? "# Page\n" : `---\n${JSON.stringify({ citations: entries })}\n---\n# Page\n`);
      const data = chance(0.4) ? `data/d${i}/file.bin` : null;
      if (data) write(data, `data ${i}\n`);
      const steps = data ? [READS[i % READS.length](path.join(dir, data))] : [];
      return { page, citations, data, spec: { specId: `s${i}`, contentPath: path.join(dir, page), tests: [{ steps }] } };
    });
    write("manni.config.yaml", "collections:\n  - name: site\n    paths: [docs]\n    externalMetadata:\n      - file: citations.yaml\n        keys: [citations]\n");
    write("citations.yaml", JSON.stringify(manifest));
    start();
    const baseCommit = git("rev-parse", "HEAD").trim();
    const dataBase = new Map(specs.filter((s) => s.data).map((s) => [s.data, read(s.data)]));

    let required = 0;
    let skipped = 0;
    for (let round = 0; round < ROUNDS; round++) {
      const log = [];
      let serial = 0;
      const fresh = () => `new ${round}.${serial++}`;
      for (let edit = int(1, 8); edit > 0; edit--) {
        const file = pick(sources);
        const text = read(file);
        if (text === null) continue;
        const lines = text.replace(/\n$/, "").split("\n");
        const at = int(0, lines.length);
        const count = int(1, 6);
        const op = pick(["insert", "insert", "delete", "replace", "replace", "move", "file", "rename", "eof", "data"]);
        log.push(`${op} ${file} at ${at} x${count}`);
        if (op === "insert") lines.splice(at, 0, ...Array.from({ length: count }, fresh));
        else if (op === "delete") lines.splice(at, count);
        else if (op === "replace") lines.splice(at, count, ...Array.from({ length: int(1, 6) }, fresh));
        else if (op === "move") {
          const moved = lines.splice(at, count);
          lines.splice(int(0, lines.length), 0, ...moved);
        } else if (op === "file") {
          fs.rmSync(path.join(dir, file));
          continue;
        } else if (op === "rename") {
          fs.renameSync(path.join(dir, file), path.join(dir, `${file}.renamed`));
          continue;
        } else if (op === "data") {
          const target = pick([...dataBase.keys()]);
          if (chance(0.3)) fs.rmSync(path.join(dir, target), { force: true });
          else write(target, fresh());
          continue;
        }
        write(file, lines.join("\n") + (op === "eof" ? "" : "\n"));
      }
      // Uncommitted, staged, or committed: all three are changes.
      const state = pick(["worktree", "staged", "committed"]);
      if (state !== "worktree") git("add", "-A");
      if (state === "committed") git("commit", "-q", "--allow-empty", "-m", "work");

      const found = findChanges({ changed: baseCommit }, { cwd: dir, env: {} });
      const out = selectAffected(specs.map((s) => s.spec), { changed: found.files, configPaths: [], citationsFor: await loadCitations(specs.map((s) => s.spec.contentPath), { cwd: dir }), baseText: found.baseText });
      const ran = new Set(out.specs.map((s) => s.specId));
      const where = `seed ${SEED}, round ${round} (${state}): ${log.join("; ")}`;

      const now = new Map(sources.map((file) => [file, read(file)]));
      for (const { spec, citations, data } of specs) {
        // The cited lines must still be there, together and in order.
        const broken = citations.find(({ file, range }) => {
          const text = now.get(file);
          if (text === null) return true;
          const was = base.get(file);
          if (!range) return text !== was.join("\n") + "\n";
          return !`\n${text.replace(/\n$/, "")}\n`.includes(`\n${was.slice(range[0] - 1, range[1]).join("\n")}\n`);
        });
        const dataChanged = data !== null && read(data) !== dataBase.get(data);
        if (broken || dataChanged) {
          required++;
          assert.ok(ran.has(spec.specId), `${spec.specId} was skipped, but ${broken ? `${broken.file}:${broken.range?.join("-")}` : data} changed. ${where}`);
        }
        const untouched = !dataChanged && citations.every(({ file }) => now.get(file) === base.get(file).join("\n") + "\n");
        if (untouched) {
          skipped++;
          assert.ok(!ran.has(spec.specId), `${spec.specId} ran, but nothing it cites or reads changed. ${where}`);
        }
      }
      git("reset", "-q", "--hard", baseCommit);
      git("clean", "-qfd");
    }
    // The rounds must exercise both answers, or the checks above prove nothing.
    assert.ok(required > ROUNDS && skipped > ROUNDS, `required ${required}, skipped ${skipped}`);
  });

  it("selects from 5,000 citations and 1,000 changed files in seconds", async function () {
    const manifest = {};
    const specs = Array.from({ length: 2500 }, (_, i) => {
      const page = `docs/p${i}.md`;
      write(page, "# Page\n");
      manifest[page] = { citations: [0, 1].map((n) => ({ source: { file: `src/f${(i + n * 7) % 2000}.ts`, lines: "1-2" } })) };
      return { specId: `s${i}`, contentPath: path.join(dir, page), tests: [{ steps: [{ loadVariables: path.join(dir, `env/${i}.env`) }, { upload: { path: [path.join(dir, `up/${i}.csv`)] } }] }] };
    });
    for (let i = 0; i < 2000; i++) write(`src/f${i}.ts`, "one\ntwo\nthree\n");
    write("manni.config.yaml", "collections:\n  - name: site\n    paths: [docs]\n    externalMetadata:\n      - file: citations.yaml\n        keys: [citations]\n");
    write("citations.yaml", JSON.stringify(manifest));
    start();
    for (let i = 0; i < 1000; i++) write(`src/f${i}.ts`, "one\nTWO\nthree\n");

    const started = Date.now();
    const found = findChanges({ changed: "HEAD" }, { cwd: dir, env: {} });
    const out = selectAffected(specs, { changed: found.files, configPaths: [], citationsFor: await loadCitations(specs.map((s) => s.contentPath), { cwd: dir }) });
    const took = Date.now() - started;
    const changed = (n) => n % 2000 < 1000;
    assert.equal(out.mainCount, specs.filter((_, i) => changed(i) || changed(i + 7)).length);
    // Loose on purpose: a slow CI runner passes, a per-spec, per-file blowup doesn't.
    assert.ok(took < 15000 + freezeAllowanceMs(process.platform, process.env), `selection took ${took} ms`);
    console.log(`      (${took} ms)`);
  });
});
