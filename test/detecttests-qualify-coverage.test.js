// Coverage-closing tests for src/core/detectTests.ts's qualifyFiles / processDitaMap
// error + not-found branches (compiled dist/core/detectTests.js).
//
// These paths are union-uncovered (the E2E suite doesn't feed dita maps, URL
// sources, or missing/heretto inputs), so covering them hermetically raises the
// cross-platform union directly. All offline:
//   - heretto:<name> with no matching integration -> warning + skip
//   - an unreachable http(s) source -> fetchFile errors -> warning + skip
//   - a nonexistent path -> statSync throws -> warning + skip
//   - a real .ditamap file with processDitaMaps enabled -> processDitaMap runs;
//     the `dita` CLI is not installed in the test env, so its `--version` probe
//     returns nonzero and processDitaMap returns null (the not-found branch).
//
// qualifyFiles isn't exported, so it's driven through the public detectTests.
// Every input here resolves to zero qualified files, so parseTests returns [].

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { detectTests } from "../dist/core/detectTests.js";

const baseConfig = () => ({ logLevel: "silent" });

describe("detectTests qualifyFiles coverage: skip/error branches", function () {
  let tmp;
  beforeEach(function () {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dd-detect-qualify-"));
  });
  afterEach(function () {
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("skips a heretto: source with no matching integration", async function () {
    const specs = await detectTests({
      config: { ...baseConfig(), input: ["heretto:does-not-exist"] },
    });
    assert.deepEqual(specs, []);
  });

  it("skips an unreachable URL source (fetchFile error)", async function () {
    this.timeout(20000);
    // Connection-refused on a closed local port fails fast and offline.
    const specs = await detectTests({
      config: { ...baseConfig(), input: ["http://127.0.0.1:1/nope.md"] },
    });
    assert.deepEqual(specs, []);
  });

  it("skips a path that cannot be accessed", async function () {
    const specs = await detectTests({
      config: {
        ...baseConfig(),
        input: [path.join(tmp, "definitely", "missing", "x.md")],
      },
    });
    assert.deepEqual(specs, []);
  });

  it("runs processDitaMap for a .ditamap input and skips when `dita` is unavailable", async function () {
    this.timeout(20000);
    const ditamap = path.join(tmp, "map.ditamap");
    fs.writeFileSync(
      ditamap,
      '<?xml version="1.0"?>\n<map><topicref href="a.dita"/></map>\n'
    );
    const specs = await detectTests({
      config: {
        ...baseConfig(),
        input: [ditamap],
        processDitaMaps: true,
      },
    });
    // dita CLI isn't installed in the test env -> processDitaMap returns null ->
    // the ditamap contributes no files.
    assert.deepEqual(specs, []);
  });
});

// A directory entry that `fs.statSync` cannot resolve must not abort the run.
//
// Regression cover for the arm64 Docker build (ADR 01096): a foreign-arch
// chromedriver reached `execFile`, glibc's ENOEXEC fallback handed it to
// /bin/sh, and the shell, running in the input directory, interpreted the
// binary as a script and left a file behind whose name is not valid UTF-8.
// `fs.readdirSync` decodes such a name lossily (U+FFFD), so re-resolving it and
// calling `fs.statSync` throws ENOENT. That unguarded throw killed the whole
// run ("ENOENT: no such file or directory, stat '/app/<binary garbage>'")
// before a single spec was parsed.
//
// The driver-side fix is the real cure; this asserts the scan is resilient
// however an entry became unreadable. Two shapes are covered because no single
// one is buildable everywhere: an undecodable filename needs Linux (APFS and
// NTFS both reject one outright), and a dangling symlink needs privileges
// Windows doesn't grant by default. Each case skips where its filesystem
// refuses to build it rather than pretending to have run.
describe("detectTests qualifyFiles: unreadable directory entries", function () {
  let tmp;
  beforeEach(function () {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dd-detect-badentry-"));
  });
  afterEach(function () {
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const writeGoodSpec = () =>
    fs.writeFileSync(
      path.join(tmp, "good.spec.json"),
      JSON.stringify({ tests: [{ steps: [{ wait: 1 }] }] })
    );

  const expectOnlyTheGoodSpec = async () => {
    const specs = await detectTests({
      config: { ...baseConfig(), input: [tmp], recursive: true },
    });
    assert.equal(specs.length, 1);
    assert.match(String(specs[0].specId), /good\.spec\.json/);
  };

  it("skips an entry whose name can't be round-tripped (the arm64 case)", async function () {
    writeGoodSpec();
    try {
      // Raw bytes that are not valid UTF-8 — the shape /bin/sh leaves behind
      // when it interprets an ELF image as a script in the input directory.
      fs.writeFileSync(
        Buffer.concat([
          Buffer.from(tmp + path.sep),
          Buffer.from([0xff, 0xfe, 0xfd]),
          Buffer.from("-side-effect"),
        ]),
        ""
      );
    } catch {
      // APFS raises EILSEQ and Windows rejects the name outright; only Linux
      // lets a non-UTF-8 filename exist, which is why the bug was Linux-only.
      this.skip();
    }
    await expectOnlyTheGoodSpec();
  });

  it("skips a dangling symlink", async function () {
    writeGoodSpec();
    try {
      fs.symlinkSync(
        path.join(tmp, "does-not-exist.json"),
        path.join(tmp, "dangling.spec.json")
      );
    } catch {
      // Windows needs Developer Mode or elevation to create a symlink.
      this.skip();
    }
    await expectOnlyTheGoodSpec();
  });
});

// Every run shares `<os.tmpdir()>/doc-detective/`, and each run's cleanTemp()
// sweeps it when it finishes. A remote input fetched there could vanish before
// parseTests read it, and its spec silently didn't run.
describe("detectTests remote input vs a concurrent temp sweep", function () {
  let server;
  let base;
  const spec = {
    specId: "remote-sweep-race",
    tests: [{ testId: "t", steps: [{ wait: 1 }] }],
  };
  before(async function () {
    const http = await import("node:http");
    server = http.createServer((req, res) => {
      if (req.url === "/b.spec.json") {
        // A concurrent run's cleanTemp() lands after the first input's fetch.
        const tempDir = path.join(os.tmpdir(), "doc-detective");
        for (const entry of fs.readdirSync(tempDir)) {
          if (entry.endsWith("_a-sweep-race.md")) fs.rmSync(path.join(tempDir, entry));
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(spec));
        return;
      }
      if (req.url === "/unnamed.spec.json") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ tests: [{ testId: "unnamed", steps: [{ wait: 1 }] }] }));
        return;
      }
      // Markdown is read in parseTests, after every input is fetched.
      res.writeHead(200, { "Content-Type": "text/markdown" });
      res.end('<!-- test {"testId":"from-markdown"} -->\n<!-- step {"wait": 1} -->\n<!-- test end -->\n');
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(async function () {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  });

  it("still parses a remote input after the shared temp dir is swept", async function () {
    this.timeout(20000);
    const { setConfig } = await import("../dist/core/config.js");
    const config = await setConfig({
      config: { ...baseConfig(), input: [`${base}/a-sweep-race.md`, `${base}/b.spec.json`] },
    });
    const specs = await detectTests({ config });
    const testIds = specs.flatMap((s) => s.tests.map((t) => t.testId));
    assert.ok(testIds.includes("from-markdown"), `got tests ${JSON.stringify(testIds)}`);
    assert.ok(testIds.includes("t"), `got tests ${JSON.stringify(testIds)}`);
  });

  // The run-owned copy has a random folder; generated IDs must not.
  it("generates the same specId for a remote input on every detection", async function () {
    this.timeout(20000);
    const { setConfig } = await import("../dist/core/config.js");
    const detect = async () =>
      (await detectTests({ config: await setConfig({ config: { ...baseConfig(), input: [`${base}/stable.md`] } }) }))
        .map((s) => s.specId);
    const first = await detect();
    assert.equal(first.length, 1);
    assert.deepEqual(await detect(), first);
  });

  // Shard jobs on different machines have different temp roots. A generated ID
  // comes from the URL, so it's the same on all of them (ADR 01275).
  it("generates the same specId for a remote input under different temp roots", async function () {
    this.timeout(20000);
    const { setConfig } = await import("../dist/core/config.js");
    const roots = fs.mkdtempSync(path.join(os.tmpdir(), "dd-roots-"));
    const saved = { TMP: process.env.TMP, TEMP: process.env.TEMP, TMPDIR: process.env.TMPDIR };
    const detect = async (root) => {
      fs.mkdirSync(root, { recursive: true });
      Object.assign(process.env, { TMP: root, TEMP: root, TMPDIR: root });
      const config = await setConfig({ config: { ...baseConfig(), input: [`${base}/stable.md`, `${base}/unnamed.spec.json`] } });
      return (await detectTests({ config })).map((s) => s.specId).sort();
    };
    let one;
    let two;
    try {
      one = await detect(path.join(roots, "one"));
      two = await detect(path.join(roots, "two"));
    } finally {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      fs.rmSync(roots, { recursive: true, force: true });
    }
    assert.equal(one.length, 2);
    assert.deepEqual(two, one);
    for (const id of one) assert.ok(!id.includes("dd-roots-"), `specId ${id} holds the temp root`);
    assert.deepEqual(one, ["http_//127.0.0.1_PORT/stable.md", "http_//127.0.0.1_PORT/unnamed.spec.json"].map((id) => id.replace("PORT", base.split(":").pop())));
  });

  it("detects a remote input listed twice once", async function () {
    this.timeout(20000);
    const { setConfig } = await import("../dist/core/config.js");
    const config = await setConfig({
      config: { ...baseConfig(), input: [`${base}/twice.md`, `${base}/twice.md`] },
    });
    assert.equal((await detectTests({ config })).length, 1);
  });
});
