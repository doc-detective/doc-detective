// A DITA map's path reaches the `dita` command as one argument, whatever
// characters it holds (ADR 01329). A stand-in `dita` on PATH records its
// arguments, so the real process launch runs on every OS without DITA-OT.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { detectTests } from "../dist/core/detectTests.js";
import { setConfig } from "../dist/core/config.js";
import { quoteBatchArg } from "../dist/core/utils.js";

const fakeDita = fileURLToPath(new URL("./core-artifacts/detection/fake-dita", import.meta.url));

describe("DITA map paths", function () {
  this.timeout(30000);

  let tmp, log, saved;
  beforeEach(function () {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dd-dita-map-"));
    log = path.join(tmp, "args.log");
    saved = { PATH: process.env.PATH, FAKE_DITA_LOG: process.env.FAKE_DITA_LOG };
    process.env.PATH = `${fakeDita}${path.delimiter}${process.env.PATH}`;
    process.env.FAKE_DITA_LOG = log;
  });
  afterEach(function () {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    for (const args of calls()) if (args[4] === "-o") fs.rmSync(args[5], { recursive: true, force: true });
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);

  async function detectMap(name, content = "<map/>\n") {
    const map = path.join(tmp, name);
    fs.writeFileSync(map, content);
    const config = await setConfig({ config: { logLevel: "silent", input: [map], processDitaMaps: true } });
    const specs = await detectTests({ config });
    return { map, specs };
  }

  // Every character here is legal in a Windows file name too. `$dd_unset` is a
  // variable that isn't set: a shell drops it, and config loading, which fills
  // in variables that are set, leaves it alone.
  for (const name of [
    "plain.ditamap",
    "user guide.ditamap",
    "guide $dd_unset & (v1); ^x 'q' `t` !a! ~ #1.ditamap",
    "guide %PATH% 100%.ditamap",
    "-v.ditamap",
  ]) {
    it(`passes ${name} to dita as one argument`, async function () {
      const { map, specs } = await detectMap(name);
      const [version, transform, ...more] = calls();
      assert.deepEqual(version, ["--version"]);
      assert.deepEqual(transform.slice(0, 5), ["-i", map, "-f", "dita", "-o"]);
      assert.equal(transform.length, 6);
      assert.deepEqual(more, []);
      assert.equal(specs.length, 1, "the topic that dita wrote is an input");
    });
  }

  it("skips a map that dita can't process", async function () {
    const { specs } = await detectMap("empty.ditamap", "");
    assert.equal(calls().length, 2);
    assert.deepEqual(specs, []);
  });
});

describe("quoteBatchArg", function () {
  it("leaves plain words bare, so a batch file can compare them", function () {
    assert.equal(quoteBatchArg("--version"), "--version");
    assert.equal(quoteBatchArg("-i"), "-i");
  });
  it("quotes everything else", function () {
    assert.equal(quoteBatchArg("C:\\my docs\\a&b.ditamap"), '"C:\\my docs\\a&b.ditamap"');
    assert.equal(quoteBatchArg(""), '""');
  });
  it("stops cmd.exe from expanding a variable", function () {
    assert.equal(quoteBatchArg("%PATH%"), '"%%cd:~,%PATH%%cd:~,%"');
  });
  it("keeps a quote or a trailing backslash from ending the argument early", function () {
    assert.equal(quoteBatchArg('a"b'), '"a""b"');
    assert.equal(quoteBatchArg("C:\\my docs\\"), '"C:\\my docs\\\\"');
    assert.equal(quoteBatchArg('a\\"b'), '"a\\\\""b"');
  });
});
