import { setConfig, outputResults, reporters, spawnCommand, setMeta, getVersionData } from "../dist/utils.js";
import { setArgs } from "../dist/cliOptions.js";
import { buildProgram } from "../dist/cliProgram.js";
import { _resetCacheForTests } from "../dist/runtime/heavyDeps.js";
import {
  appendQueryParams,
  compileFilter,
  matchesFilter,
  selectSpecsForRun,
  parseShard,
  selectShard,
  shardConfigKey,
  specFileDigest,
  phaseOf,
  serializeBrowserResult,
  matchesExpectedOutput,
} from "../dist/core/utils.js";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import http from "node:http";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

before(async function () {
  const { expect } = await import("chai");
  global.expect = expect;
});

describe("Util tests", function () {
  // Test that arguments are parsed correctly
  it("spawnCommand doesn't deadlock on a child that fills stderr", async function () {
    this.timeout(20000);
    const result = await spawnCommand("node", [
      "-e",
      "process.stderr.write(\"x\".repeat(1024 * 1024)); process.stdout.write(\"done\")",
    ]);
    expect(result.stdout).to.equal("done");
    expect(result.stderr).to.have.lengthOf(1024 * 1024);
    expect(result.exitCode).to.equal(0);
  });

  it("CLI parses arguments correctly", function () {
    const argSets = [
      {
        args: ["node", "runTests.js", "--input", "input.spec.json"],
        expected: { input: "input.spec.json" },
      },
      {
        args: [
          "node",
          "runTests.js",
          "--input",
          "input.spec.json",
          "--logLevel",
          "debug",
        ],
        expected: { input: "input.spec.json", logLevel: "debug" },
      },
      {
        args: [
          "node",
          "runTests.js",
          "--input",
          "input.spec.json",
          "--logLevel",
          "debug",
          "--config",
          "config.json",
        ],

        expected: { input: "input.spec.json", logLevel: "debug", config: "config.json" },
      },
      {
        args: [
          "node",
          "runTests.js",
          "--input",
          "input.spec.json",
          "--output-dir",
          ".",
          "--logLevel",
          "debug",
          "--config",
          "config.json",
        ],
        expected: {
          input: "input.spec.json",
          outputDir: ".",
          logLevel: "debug",
          config: "config.json",
        },
      },
      {
        args: [
          "node",
          "runTests.js",
          "--input",
          "input.spec.json",
          "--allow-unsafe",
        ],
        expected: {
          input: "input.spec.json",
          allowUnsafe: true,
        },
      },
    ];
    argSets.forEach((argSet) => {
      expect(setArgs(argSet.args)).to.deep.include(argSet.expected);
    });
  });

  it("CLI parses --test and --spec arguments correctly", function () {
    const test = setArgs(["node", "runTests.js", "--test", "foo,bar"]);
    expect(test.test).to.equal("foo,bar");

    const spec = setArgs(["node", "runTests.js", "--spec", "baz"]);
    expect(spec.spec).to.equal("baz");

    const aliasedTest = setArgs(["node", "runTests.js", "-t", "abc"]);
    expect(aliasedTest.test).to.equal("abc");

    const aliasedSpec = setArgs(["node", "runTests.js", "-s", "xyz"]);
    expect(aliasedSpec.spec).to.equal("xyz");
  });

  it("CLI parses --dry-run as a boolean", function () {
    const on = setArgs(["node", "runTests.js", "--dry-run"]);
    expect(on.dryRun).to.equal(true);

    const off = setArgs(["node", "runTests.js", "--no-dry-run"]);
    expect(off.dryRun).to.equal(false);

    const absent = setArgs(["node", "runTests.js", "--input", "."]);
    expect(absent.dryRun).to.equal(undefined);

    // -n alias
    const aliased = setArgs(["node", "runTests.js", "-n"]);
    expect(aliased.dryRun).to.equal(true);
  });

  // ADR 01166: one comma-separated value, given once, each name checked.
  it("CLI parses --reporters as one comma-separated list", function () {
    expect(setArgs(["node", "runTests.js", "--reporters", "html"]).reporters).to.equal("html");
    expect(setArgs(["node", "runTests.js", "-r", "terminal,json,html"]).reporters).to.equal("terminal,json,html");
    expect(() => setArgs(["node", "runTests.js", "-r", "json", "-r", "html"])).to.throw(
      "error: option '-r, --reporters <names>' argument 'html' is invalid. Give it once, as a comma-separated list: json,html."
    );
    expect(() => setArgs(["node", "runTests.js", "-r", "json,bogus"])).to.throw(
      "Allowed choices are terminal, json, html, runFolder, junit, markdown, cucumber."
    );
  });

  it("CLI rejects a repeated list flag, and names the comma form", function () {
    expect(() => setArgs(["node", "runTests.js", "-i", "a", "-i", "b"])).to.throw(
      "error: option '-i, --input <paths>' argument 'b' is invalid. Give it once, as a comma-separated list: a,b."
    );
    expect(() => setArgs(["node", "runTests.js", "-t", "a", "--test", "b"])).to.throw(/Give it once.*: a,b\./);
    expect(() => setArgs(["node", "runTests.js", "-s", "a", "-s", "b"])).to.throw(/Give it once.*: a,b\./);
  });

  it("CLI takes `true` for --concurrent-runners, as config does", function () {
    expect(setArgs(["node", "runTests.js", "--concurrent-runners", "true"]).concurrentRunners).to.equal("true");
  });

  it("outputResults respects reporters option for html", async function () {
    const os = await import("node:os");
    const tmpDir = fs.mkdtempSync(path.join(os.default.tmpdir(), "dd-cli-test-"));
    try {
      const sampleResults = {
        reportId: "cli-test",
        summary: {
          specs: { pass: 1, fail: 0, warning: 0, skipped: 0 },
          tests: { pass: 1, fail: 0, warning: 0, skipped: 0 },
          contexts: { pass: 1, fail: 0, warning: 0, skipped: 0 },
          steps: { pass: 1, fail: 0, warning: 0, skipped: 0 },
        },
        specs: [{
          result: "PASS", specId: "s1", description: "test",
          tests: [{ result: "PASS", testId: "t1", description: "t",
            contexts: [{ result: "PASS", contextId: "c1", platform: "linux",
              steps: [{ result: "PASS", stepId: "st1", goTo: "https://example.com", duration: 10 }]
            }]
          }]
        }],
      };
      const results = await outputResults({}, tmpDir, sampleResults, {
        reporters: ["html"],
        command: "runTests",
      });
      const htmlPath = results[0];
      expect(htmlPath).to.match(/\.html$/);
      expect(fs.existsSync(htmlPath)).to.be.true;
      const content = fs.readFileSync(htmlPath, "utf-8");
      expect(content).to.include("<!DOCTYPE html>");
      expect(content).to.include("window.REPORT_DATA");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("CLI setConfig warns about a deprecated env override, for runs that skip core setConfig", async function () {
    this.timeout(5000);
    const { resetEnvFlagWarnings, setEnvWarningSink, checkDeprecatedEnv } = await import("../dist/envFlag.js");
    const name = "DOC_DETECTIVE_PTY_PROBE_TIMEOUT_MS";
    const prev = process.env[name];
    resetEnvFlagWarnings();
    process.env[name] = "1000";
    const written = [];
    const origErr = console.error;
    const origWrite = process.stderr.write;
    console.error = (...a) => written.push(a.join(" "));
    process.stderr.write = (chunk, ...rest) => (written.push(String(chunk)), true);
    try {
      await setConfig({ configPath: null, args: setArgs(["node", "x"]) });
      console.error = origErr;
      process.stderr.write = origWrite;
      // The warning reached the user, not just the queue.
      expect(written.join("")).to.include(`\`${name}\` is deprecated. Unset it to use the default.`);
      // And it's marked warned, so a second check prints nothing.
      const printed = [];
      setEnvWarningSink((m) => printed.push(m));
      checkDeprecatedEnv();
      expect(printed).to.deep.equal([]);
    } finally {
      console.error = origErr;
      process.stderr.write = origWrite;
      if (prev === undefined) delete process.env[name];
      else process.env[name] = prev;
      resetEnvFlagWarnings();
    }
  });

  it("setConfig stores --test and --spec args on config.testFilter / config.specFilter", async function () {
    this.timeout(5000);
    const args1 = setArgs(["node", "runTests.js", "--test", "foo"]);
    const config1 = await setConfig({ configPath: null, args: args1 });
    expect(config1.testFilter).to.deep.equal(["foo"]);
    expect(config1.specFilter).to.equal(undefined);

    const args2 = setArgs(["node", "runTests.js", "--spec", "x,y"]);
    const config2 = await setConfig({ configPath: null, args: args2 });
    expect(config2.specFilter).to.deep.equal(["x", "y"]);
    expect(config2.testFilter).to.equal(undefined);

    const args3 = setArgs(["node", "runTests.js", "--test", "foo, bar , baz"]);
    const config3 = await setConfig({ configPath: null, args: args3 });
    expect(config3.testFilter).to.deep.equal(["foo", "bar", "baz"]);

    const args4 = setArgs(["node", "runTests.js", "--input", "."]);
    const config4 = await setConfig({ configPath: null, args: args4 });
    expect(config4.testFilter).to.equal(undefined);
    expect(config4.specFilter).to.equal(undefined);
  });

  it("CLI parses --ignore once, as a comma-separated list (ADR 01278)", function () {
    expect(setArgs(["node", "x", "--ignore", "a/**,b"]).ignore).to.equal("a/**,b");
    expect(setArgs(["node", "x", "--input", "."]).ignore).to.equal(undefined);
  });

  it("setConfig stores --ignore on config.ignore, resolved from the working directory (ADR 01278)", async function () {
    this.timeout(5000);
    const set = (...flags) => setConfig({ configPath: null, args: setArgs(["node", "x", ...flags]) });
    expect((await set("--ignore", "docs/drafts/**, **/*.draft.md ,")).ignore).to.deep.equal([
      path.resolve("docs/drafts/**"),
      path.resolve("**/*.draft.md"),
    ]);
    expect((await set("--input", ".")).ignore).to.equal(undefined);
  });

  it("setConfig resolves config-file ignore against the config file's folder (ADR 01278)", async function () {
    this.timeout(5000);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-ignore-"));
    try {
      const file = path.join(dir, "config.json");
      fs.writeFileSync(file, JSON.stringify({ ignore: ["drafts/**"] }));
      const fromFile = await setConfig({ configPath: file, args: setArgs(["node", "x"]) });
      expect(fromFile.ignore).to.deep.equal([path.join(dir, "drafts/**")]);
      const overridden = await setConfig({ configPath: file, args: setArgs(["node", "x", "--ignore", "x"]) });
      expect(overridden.ignore).to.deep.equal([path.resolve("x")]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("setConfig stores --dry-run on config.dryRun and applies schema default when absent", async function () {
    this.timeout(5000);
    const argsOn = setArgs(["node", "runTests.js", "--dry-run"]);
    const configOn = await setConfig({ configPath: null, args: argsOn });
    expect(configOn.dryRun).to.equal(true);

    const argsOff = setArgs(["node", "runTests.js", "--no-dry-run"]);
    const configOff = await setConfig({ configPath: null, args: argsOff });
    expect(configOff.dryRun).to.equal(false);

    // Schema default is false; absent flag yields false (AJV useDefaults).
    const argsAbsent = setArgs(["node", "runTests.js", "--input", "."]);
    expect(argsAbsent.dryRun).to.equal(undefined);
    const configAbsent = await setConfig({ configPath: null, args: argsAbsent });
    expect(configAbsent.dryRun).to.equal(false);
  });

  it("CLI parses --compare-to and --no-compare-to", function () {
    expect(setArgs(["node", "x", "--compare-to", "previous"]).compareTo).to.equal("previous");
    expect(setArgs(["node", "x", "--no-compare-to"]).compareTo).to.equal(false);
    expect(setArgs(["node", "x", "--input", "."]).compareTo).to.equal(undefined);
    expect(setArgs(["node", "x", "--compare-to", "a", "--no-compare-to"]).compareToConflict).to.equal(true);
    expect(setArgs(["node", "x", "--compare-to", "a"]).compareToConflict).to.equal(undefined);
  });

  it("setConfig stores --compare-to on config.compareTo, resolved from the working directory", async function () {
    this.timeout(5000);
    const set = (...flags) => setConfig({ configPath: null, args: setArgs(["node", "x", ...flags]) });
    expect((await set("--compare-to", "previous")).compareTo).to.equal("previous");
    expect((await set("--compare-to", "old/results.json")).compareTo).to.equal(path.resolve("old/results.json"));
    expect((await set("--no-compare-to")).compareTo).to.equal(false);
    expect((await set("--input", ".")).compareTo).to.equal(undefined);
  });

  it("setConfig refuses a blank --compare-to, both forms, and --dry-run with --compare-to", async function () {
    this.timeout(5000);
    for (const [flags, message] of [
      [["--compare-to", ""], "Couldn't compare runs: `--compare-to` needs a path or `previous`."],
      [["--compare-to", "  "], "Couldn't compare runs: `--compare-to` needs a path or `previous`."],
      [["--compare-to", "a", "--no-compare-to"], "set `--compare-to` or `--no-compare-to`, not both."],
      [["--no-compare-to", "--compare-to", "a"], "set `--compare-to` or `--no-compare-to`, not both."],
      [["--dry-run", "--compare-to", "a"], "set `--dry-run` or `--compare-to`, not both."],
    ]) {
      let error;
      try {
        await setConfig({ configPath: null, args: setArgs(["node", "x", ...flags]) });
      } catch (caught) {
        error = caught;
      }
      expect(error?.message, flags.join(" ")).to.equal(message);
    }
    // A dry run with no comparison flag is fine: the default isn't explicit.
    expect((await setConfig({ configPath: null, args: setArgs(["node", "x", "--dry-run"]) })).dryRun).to.equal(true);
  });

  it("CLI parses --fail-on and refuses other values", function () {
    expect(setArgs(["node", "x", "--fail-on", "new"]).failOn).to.equal("new");
    expect(setArgs(["node", "x", "--fail-on", "any"]).failOn).to.equal("any");
    expect(setArgs(["node", "x", "--input", "."]).failOn).to.equal(undefined);
  });

  it("setConfig stores --fail-on on config.failOn, over config, defaulting to any", async function () {
    this.timeout(5000);
    const set = (...flags) => setConfig({ configPath: null, args: setArgs(["node", "x", ...flags]) });
    expect((await set("--fail-on", "new")).failOn).to.equal("new");
    expect((await set("--fail-on", "any")).failOn).to.equal("any");
    expect((await set("--input", ".")).failOn).to.equal("any");
  });

  it("setConfig refuses failOn new without a comparison", async function () {
    this.timeout(5000);
    let error;
    try {
      await setConfig({ configPath: null, args: setArgs(["node", "x", "--fail-on", "new", "--no-compare-to"]) });
    } catch (caught) {
      error = caught;
    }
    expect(error?.message).to.equal(
      "Couldn't use `failOn: new`: it needs a comparison. Remove `compareTo: false` or `--no-compare-to`."
    );
    // --fail-on any with no comparison is fine.
    const config = await setConfig({ configPath: null, args: setArgs(["node", "x", "--fail-on", "any", "--no-compare-to"]) });
    expect(config.failOn).to.equal("any");
  });

  it("isDebugRequested: returns true only for truthy DOC_DETECTIVE_DEBUG values", async function () {
    const { isDebugRequested } = await import("../dist/utils.js");
    const prev = process.env.DOC_DETECTIVE_DEBUG;
    try {
      for (const v of ["true", "TRUE", "1", "yes", "Yes", "true ", "  1  ", "\tyes\n"]) {
        process.env.DOC_DETECTIVE_DEBUG = v;
        expect(isDebugRequested(), `value: ${JSON.stringify(v)}`).to.equal(true);
      }
      for (const v of ["false", "0", "no", "", "off"]) {
        process.env.DOC_DETECTIVE_DEBUG = v;
        expect(isDebugRequested()).to.equal(false);
      }
      delete process.env.DOC_DETECTIVE_DEBUG;
      expect(isDebugRequested()).to.equal(false);
    } finally {
      if (prev === undefined) delete process.env.DOC_DETECTIVE_DEBUG;
      else process.env.DOC_DETECTIVE_DEBUG = prev;
    }
  });

  it("setConfig: accepts a config with the deprecated `debug` field (ignored, not rejected)", async function () {
    this.timeout(5000);
    const { setConfig } = await import("../dist/utils.js");
    const fs = await import("node:fs");
    const path = await import("node:path");
    const os = await import("node:os");
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dd-debug-deprecated-"));
    try {
      const configPath = path.join(tmp, ".doc-detective.json");
      // Old configs that still carry `debug` must keep validating; the
      // field is deprecated and has no runtime effect.
      fs.writeFileSync(configPath, JSON.stringify({ debug: true, input: "." }));
      const config = await setConfig({ configPath, args: {} });
      expect(config).to.be.an("object");
      expect(config.input).to.exist;
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("setConfig: throws (does not return null) when an explicit config path can't be read", async function () {
    this.timeout(5000);
    const { setConfig } = await import("../dist/utils.js");
    const path = await import("node:path");
    const os = await import("node:os");
    const missing = path.join(
      os.tmpdir(),
      `dd-nonexistent-config-${process.pid}-${Date.now()}.json`
    );
    let threw = null;
    try {
      await setConfig({ configPath: missing, args: {} });
    } catch (err) {
      threw = err;
    }
    expect(threw, "expected setConfig to throw on an unreadable config path").to.be.an(
      "error"
    );
    expect(threw.message).to.match(/config file/i);
  });

  it("setConfig: throws a targeted error when DOC_DETECTIVE_CONFIG is valid JSON but not an object", async function () {
    this.timeout(5000);
    const { setConfig } = await import("../dist/utils.js");
    const prev = process.env.DOC_DETECTIVE_CONFIG;
    try {
      for (const bad of ["null", "true", "42", "[1,2]", '"str"']) {
        process.env.DOC_DETECTIVE_CONFIG = bad;
        let threw = null;
        try {
          await setConfig({ configPath: null, args: {} });
        } catch (err) {
          threw = err;
        }
        expect(threw, `expected throw for DOC_DETECTIVE_CONFIG=${bad}`).to.be.an(
          "error"
        );
        expect(threw.message).to.match(/DOC_DETECTIVE_CONFIG/);
      }
    } finally {
      if (prev === undefined) delete process.env.DOC_DETECTIVE_CONFIG;
      else process.env.DOC_DETECTIVE_CONFIG = prev;
    }
  });

  it("setConfig stores --hints / --no-hints on config.hints.enabled", async function () {
    this.timeout(5000);
    // --no-hints turns hints off
    const argsOff = setArgs(["node", "runTests.js", "--no-hints"]);
    expect(argsOff.hints).to.equal(false);
    const configOff = await setConfig({ configPath: null, args: argsOff });
    expect(configOff.hints).to.deep.equal({ enabled: false });

    // --hints leaves hints on (the default)
    const argsOn = setArgs(["node", "runTests.js", "--hints"]);
    expect(argsOn.hints).to.equal(true);
    const configOn = await setConfig({ configPath: null, args: argsOn });
    expect(configOn.hints).to.deep.equal({ enabled: true });

    // Absent flag — schema default kicks in via AJV useDefaults.
    const argsAbsent = setArgs(["node", "runTests.js", "--input", "."]);
    expect(argsAbsent.hints).to.be.undefined;
    const configAbsent = await setConfig({ configPath: null, args: argsAbsent });
    expect(configAbsent.hints).to.deep.equal({ enabled: true });
  });

  it("setConfig stores --verification on config.verification.write", async function () {
    this.timeout(5000);
    for (const [flag, write] of [["true", true], ["false", false], ["existing", "existing"]]) {
      const args = { verification: flag };
      expect(args.verification).to.equal(flag);
      const config = await setConfig({ configPath: null, args });
      expect(config.verification, flag).to.deep.equal({ write });
    }

    // An unknown value is rejected by the parser.
    expect(() => setArgs(["node", "runTests.js", "--verification", "always"])).to.throw();

    // Absent flag: the schema default.
    const argsAbsent = setArgs(["node", "runTests.js", "--input", "."]);
    expect(argsAbsent.verification).to.be.undefined;
    const configAbsent = await setConfig({ configPath: null, args: argsAbsent });
    expect(configAbsent.verification).to.deep.equal({ write: "existing" });
  });

  it("CLI parses --auto-update / --no-auto-update as boolean", function () {
    const on = setArgs(["node", "runTests.js", "--auto-update"]);
    expect(on.autoUpdate).to.equal(true);

    const off = setArgs(["node", "runTests.js", "--no-auto-update"]);
    expect(off.autoUpdate).to.equal(false);

    const absent = setArgs(["node", "runTests.js", "--input", "."]);
    expect(absent.autoUpdate).to.equal(undefined);
  });

  it("setConfig stores --no-auto-update on config.autoUpdate and applies schema default when absent", async function () {
    this.timeout(5000);
    const argsOff = setArgs(["node", "runTests.js", "--no-auto-update"]);
    const configOff = await setConfig({ configPath: null, args: argsOff });
    expect(configOff.autoUpdate).to.equal(false);

    const argsOn = setArgs(["node", "runTests.js", "--auto-update"]);
    const configOn = await setConfig({ configPath: null, args: argsOn });
    expect(configOn.autoUpdate).to.equal(true);

    // No schema default: an absent flag leaves the key unset, which the runner treats as on.
    // CI sets DOC_DETECTIVE_SKIP_AUTO_UPDATE, which would turn it off (ADR 01165).
    const skip = process.env.DOC_DETECTIVE_SKIP_AUTO_UPDATE;
    delete process.env.DOC_DETECTIVE_SKIP_AUTO_UPDATE;
    try {
      const argsAbsent = setArgs(["node", "runTests.js", "--input", "."]);
      expect(argsAbsent.autoUpdate).to.equal(undefined);
      const configAbsent = await setConfig({ configPath: null, args: argsAbsent });
      expect(configAbsent.autoUpdate).to.equal(true);
    } finally {
      if (skip !== undefined) process.env.DOC_DETECTIVE_SKIP_AUTO_UPDATE = skip;
    }
  });

  it("CLI parses --exit-on-fail / --no-exit-on-fail as boolean", function () {
    const on = setArgs(["node", "runTests.js", "--exit-on-fail"]);
    expect(on.exitOnFail).to.equal(true);

    const off = setArgs(["node", "runTests.js", "--no-exit-on-fail"]);
    expect(off.exitOnFail).to.equal(false);

    const absent = setArgs(["node", "runTests.js", "--input", "."]);
    expect(absent.exitOnFail).to.equal(undefined);
  });

  it("setConfig stores --exit-on-fail on config.exitOnFail and applies schema default when absent", async function () {
    this.timeout(5000);
    const argsOn = setArgs(["node", "runTests.js", "--exit-on-fail"]);
    const configOn = await setConfig({ configPath: null, args: argsOn });
    expect(configOn.exitOnFail).to.equal(true);

    const argsOff = setArgs(["node", "runTests.js", "--no-exit-on-fail"]);
    const configOff = await setConfig({ configPath: null, args: argsOff });
    expect(configOff.exitOnFail).to.equal(false);

    // No schema default: an absent flag leaves the key unset, which the runner treats as on.
    const argsAbsent = setArgs(["node", "runTests.js", "--input", "."]);
    expect(argsAbsent.exitOnFail).to.equal(undefined);
    const configAbsent = await setConfig({ configPath: null, args: argsAbsent });
    expect(configAbsent.exitOnFail).to.equal(true);
  });

  it("--no-exit-on-fail overrides exitOnFail:true from a config file (CLI wins)", async function () {
    this.timeout(5000);
    const os = await import("node:os");
    const tmpDir = fs.mkdtempSync(path.join(os.default.tmpdir(), "dd-eof-precedence-"));
    try {
      const cfgPath = path.join(tmpDir, "config.json");
      fs.writeFileSync(cfgPath, JSON.stringify({ exitOnFail: true }));

      // File config sets it true; the CLI override must win and turn it off.
      const argsOff = setArgs(["node", "runTests.js", "--no-exit-on-fail"]);
      const configOff = await setConfig({ configPath: cfgPath, args: argsOff });
      expect(configOff.exitOnFail).to.equal(false);

      // With no flag, the file value stands.
      const argsAbsent = setArgs(["node", "runTests.js", "--input", "."]);
      const configFile = await setConfig({ configPath: cfgPath, args: argsAbsent });
      expect(configFile.exitOnFail).to.equal(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("CLI parses --auto-screenshot / --no-auto-screenshot as boolean", function () {
    const on = setArgs(["node", "runTests.js", "--auto-screenshot"]);
    expect(on.autoScreenshot).to.equal(true);

    const off = setArgs(["node", "runTests.js", "--no-auto-screenshot"]);
    expect(off.autoScreenshot).to.equal(false);

    const absent = setArgs(["node", "runTests.js", "--input", "."]);
    expect(absent.autoScreenshot).to.equal(undefined);
  });

  it("setConfig stores --auto-screenshot on config.autoScreenshot and leaves it unset when absent", async function () {
    this.timeout(5000);
    const argsOn = setArgs(["node", "runTests.js", "--auto-screenshot"]);
    const configOn = await setConfig({ configPath: null, args: argsOn });
    expect(configOn.autoScreenshot).to.equal(true);

    const argsOff = setArgs(["node", "runTests.js", "--no-auto-screenshot"]);
    const configOff = await setConfig({ configPath: null, args: argsOff });
    expect(configOff.autoScreenshot).to.equal(false);

    // No schema default: an absent flag leaves the key unset, which the runner treats as on.
    const argsAbsent = setArgs(["node", "runTests.js", "--input", "."]);
    expect(argsAbsent.autoScreenshot).to.equal(undefined);
    const configAbsent = await setConfig({ configPath: null, args: argsAbsent });
    expect(configAbsent.autoScreenshot).to.equal(undefined);
  });

  it("CLI parses --auto-record / --no-auto-record as boolean", function () {
    const on = setArgs(["node", "runTests.js", "--auto-record"]);
    expect(on.autoRecord).to.equal(true);

    const off = setArgs(["node", "runTests.js", "--no-auto-record"]);
    expect(off.autoRecord).to.equal(false);

    const absent = setArgs(["node", "runTests.js", "--input", "."]);
    expect(absent.autoRecord).to.equal(undefined);
  });

  it("setConfig stores --auto-record on config.autoRecord and leaves it unset when absent", async function () {
    this.timeout(5000);
    const argsOn = setArgs(["node", "runTests.js", "--auto-record"]);
    const configOn = await setConfig({ configPath: null, args: argsOn });
    expect(configOn.autoRecord).to.equal(true);

    const argsOff = setArgs(["node", "runTests.js", "--no-auto-record"]);
    const configOff = await setConfig({ configPath: null, args: argsOff });
    expect(configOff.autoRecord).to.equal(false);

    // No schema default: an absent flag leaves the key unset, which the runner treats as on.
    const argsAbsent = setArgs(["node", "runTests.js", "--input", "."]);
    expect(argsAbsent.autoRecord).to.equal(undefined);
    const configAbsent = await setConfig({ configPath: null, args: argsAbsent });
    expect(configAbsent.autoRecord).to.equal(undefined);
  });

  it("CLI parses --cache-dir as a string", function () {
    const set = setArgs(["node", "runTests.js", "--cache-dir", "/tmp/ddc"]);
    expect(set.cacheDir).to.equal("/tmp/ddc");

    const absent = setArgs(["node", "runTests.js", "--input", "."]);
    expect(absent.cacheDir).to.equal(undefined);
  });

  it("setConfig stores --cache-dir on config.cacheDir; absent leaves it undefined", async function () {
    this.timeout(5000);
    const args = setArgs(["node", "runTests.js", "--cache-dir", "/tmp/ddc"]);
    const config = await setConfig({ configPath: null, args });
    // Absolute, against the working directory (ADR 01165).
    expect(config.cacheDir).to.equal(path.resolve("/tmp/ddc"));

    const argsAbsent = setArgs(["node", "runTests.js", "--input", "."]);
    const configAbsent = await setConfig({ configPath: null, args: argsAbsent });
    // No schema default — absent means the cacheDir helper falls back to os.tmpdir().
    expect(configAbsent.cacheDir).to.equal(undefined);
  });

  it("CLI parses --browser-fallback as a string", function () {
    const set = setArgs(["node", "runTests.js", "--browser-fallback", "off"]);
    expect(set.browserFallback).to.equal("off");

    const absent = setArgs(["node", "runTests.js", "--input", "."]);
    expect(absent.browserFallback).to.equal(undefined);
  });

  it("setConfig stores --browser-fallback on config.browserFallback; absent uses the schema default 'auto'", async function () {
    this.timeout(5000);
    for (const mode of ["auto", "explicit", "off"]) {
      const args = setArgs(["node", "runTests.js", "--browser-fallback", mode]);
      const config = await setConfig({ configPath: null, args });
      expect(config.browserFallback, `mode: ${mode}`).to.equal(mode);
    }

    const argsAbsent = setArgs(["node", "runTests.js", "--input", "."]);
    const configAbsent = await setConfig({ configPath: null, args: argsAbsent });
    expect(configAbsent.browserFallback).to.equal("auto");
  });

  it("CLI rejects an invalid --browser-fallback value", function () {
    expect(() => setArgs(["node", "runTests.js", "--browser-fallback", "sometimes"])).to.throw();
  });

  it("CLI parses --overwrite-screenshots; the bare flag means 'true'", function () {
    for (const mode of ["true", "false", "aboveVariation"]) {
      expect(setArgs(["node", "runTests.js", "--overwrite-screenshots", mode]).overwriteScreenshots).to.equal(mode);
    }
    expect(setArgs(["node", "runTests.js", "--overwrite-screenshots"]).overwriteScreenshots).to.equal("true");
    expect(setArgs(["node", "runTests.js", "--input", "."]).overwriteScreenshots).to.equal(undefined);
    expect(() => setArgs(["node", "runTests.js", "--overwrite-screenshots", "maybe"])).to.throw();
  });

  it("setConfig stores --overwrite-screenshots on config.overwriteScreenshots; absent leaves it unset", async function () {
    this.timeout(5000);
    for (const mode of ["true", "false", "aboveVariation"]) {
      const args = setArgs(["node", "runTests.js", "--overwrite-screenshots", mode]);
      const config = await setConfig({ configPath: null, args });
      expect(config.overwriteScreenshots, `mode: ${mode}`).to.equal(mode);
    }
    const bare = await setConfig({ configPath: null, args: setArgs(["node", "runTests.js", "--overwrite-screenshots"]) });
    expect(bare.overwriteScreenshots).to.equal("true");
    const absent = await setConfig({ configPath: null, args: setArgs(["node", "runTests.js", "--input", "."]) });
    expect(absent.overwriteScreenshots).to.equal(undefined);
  });

  it("CLI parses --concurrent-runners as a number or auto, and requires a value", function () {
    const numeric = setArgs(["node", "runTests.js", "--concurrent-runners", "4"]);
    expect(numeric.concurrentRunners).to.equal("4");

    const auto = setArgs(["node", "runTests.js", "--concurrent-runners", "auto"]);
    expect(auto.concurrentRunners).to.equal("auto");
    expect(() => setArgs(["node", "runTests.js", "--concurrent-runners"])).to.throw();
    expect(() => setArgs(["node", "runTests.js", "--concurrent-runners", "abc"])).to.throw();

    const absent = setArgs(["node", "runTests.js", "--input", "."]);
    expect(absent.concurrentRunners).to.equal(undefined);
  });

  it("CLI parses --shard as `<index>/<total>` (ADR 01275)", function () {
    expect(setArgs(["node", "runTests.js", "--shard", "2/4"]).shard).to.equal("2/4");
    expect(setArgs(["node", "runTests.js", "--input", "."]).shard).to.equal(undefined);
    for (const bad of ["2-4", "/4", "2/0", "abc"]) {
      expect(() => setArgs(["node", "runTests.js", "--shard", bad]), bad).to.throw(
        "Expected `<index>/<total>`, like `2/4`."
      );
    }
    for (const bad of ["5/4", "0/4"]) {
      expect(() => setArgs(["node", "runTests.js", "--shard", bad]), bad).to.throw("Expected an index from 1 to 4.");
    }
  });

  it("CLI parses --changed and --related, bare or with a value (ADR 01295)", function () {
    expect(setArgs(["node", "runTests.js", "--changed"]).changed).to.equal(true);
    expect(setArgs(["node", "runTests.js", "--changed", "origin/main"]).changed).to.equal("origin/main");
    expect(setArgs(["node", "runTests.js", "--changed", "--input", "."]).changed).to.equal(true);
    expect(setArgs(["node", "runTests.js", "--related"]).related).to.equal(true);
    expect(setArgs(["node", "runTests.js", "--related", "a.ts, b.md"]).related).to.equal("a.ts, b.md");
    expect(setArgs(["node", "runTests.js", "--input", "."]).changed).to.equal(undefined);
    expect(() => setArgs(["node", "runTests.js", "--related", "a", "--related", "b"])).to.throw(
      "Give it once, as a comma-separated list"
    );
  });

  it("setConfig maps --changed and --related to config (ADR 01295)", async function () {
    this.timeout(5000);
    const set = (argv) => setConfig({ configPath: null, args: setArgs(["node", "runTests.js", ...argv]) });
    expect((await set(["--changed"])).changed).to.equal(true);
    expect((await set(["--changed", "v2"])).changed).to.equal("v2");
    expect((await set(["--related"])).related).to.equal(true);
    expect((await set(["--related", " a.ts, ,b.md "])).related).to.deep.equal(["a.ts", "b.md"]);
    const absent = await set(["--input", "."]);
    expect(absent.changed).to.equal(undefined);
    expect(absent.related).to.equal(undefined);
  });

  it("setConfig maps --shard to config.shard, over a config value", async function () {
    this.timeout(5000);
    const config = await setConfig({ configPath: null, args: setArgs(["node", "runTests.js", "--shard", "3/4"]) });
    expect(config.shard).to.equal("3/4");
    const absent = await setConfig({ configPath: null, args: setArgs(["node", "runTests.js", "--input", "."]) });
    expect(absent.shard).to.equal(undefined);
  });

  it("setConfig maps --concurrent-runners to config.concurrentRunners", async function () {
    this.timeout(5000);
    const argsNumeric = setArgs([
      "node",
      "runTests.js",
      "--concurrent-runners",
      "4",
    ]);
    const configNumeric = await setConfig({
      configPath: null,
      args: argsNumeric,
    });
    expect(configNumeric.concurrentRunners).to.equal(4);

    // `auto` and `true` opt into CPU-count mode (resolved to a concrete
    // integer by the core runner, not here).
    const argsBare = setArgs(["node", "runTests.js", "--concurrent-runners", "auto"]);
    const configBare = await setConfig({ configPath: null, args: argsBare });
    expect(configBare.concurrentRunners).to.equal(true);

    const argsTrue = setArgs(["node", "runTests.js", "--concurrent-runners", "true"]);
    const configTrue = await setConfig({ configPath: null, args: argsTrue });
    expect(configTrue.concurrentRunners).to.equal(true);

    // Absent flag — schema default 1 via AJV useDefaults.
    const argsAbsent = setArgs(["node", "runTests.js", "--input", "."]);
    expect(argsAbsent.concurrentRunners).to.equal(undefined);
    const configAbsent = await setConfig({ configPath: null, args: argsAbsent });
    expect(configAbsent.concurrentRunners).to.equal(1);
  });

  it("setConfig ignores empty --cache-dir override", async function () {
    this.timeout(5000);
    const args = setArgs(["node", "runTests.js", "--cache-dir", ""]);
    const config = await setConfig({ configPath: null, args });
    // Empty string would be invalid against the schema (minLength: 1); the
    // override block should not apply it, leaving the field undefined.
    expect(config.cacheDir).to.equal(undefined);
  });

  it("setConfig ignores a whitespace-only --cache-dir", async function () {
    this.timeout(5000);
    const args = setArgs(["node", "runTests.js", "--cache-dir", "   "]);
    const config = await setConfig({ configPath: null, args });
    expect(config.cacheDir).to.equal(undefined);
  });

  it("setConfig trims --cache-dir and makes it absolute", async function () {
    this.timeout(5000);
    const args = setArgs(["node", "runTests.js", "--cache-dir", "  /tmp/dd  "]);
    const config = await setConfig({ configPath: null, args });
    expect(config.cacheDir).to.equal(path.resolve("/tmp/dd"));
  });

  it("setConfig stores --reporters arg on config.reporters", async function () {
    this.timeout(5000);
    const args = setArgs(["node", "runTests.js", "--reporters", "html, terminal"]);
    const config = await setConfig({ configPath: null, args });
    expect(config.reporters).to.deep.equal(["html", "terminal"]);
  });

  it("setConfig applies schema default reporters when arg is absent", async function () {
    this.timeout(5000);
    const args = setArgs(["node", "runTests.js", "--input", "."]);
    expect(args.reporters).to.be.undefined;
    const config = await setConfig({ configPath: null, args });
    // Schema default is ["terminal", "runFolder"] — AJV useDefaults
    // applies it during validation when the --reporters arg is not provided.
    expect(config.reporters).to.deep.equal(["terminal", "runFolder"]);
  });

  it("outputResults uses config.reporters as source of truth", async function () {
    const os = await import("node:os");
    const tmpDir = fs.mkdtempSync(path.join(os.default.tmpdir(), "dd-config-reporters-"));
    try {
      const sampleResults = {
        reportId: "cfg-test",
        summary: {
          specs: { pass: 1, fail: 0, warning: 0, skipped: 0 },
          tests: { pass: 1, fail: 0, warning: 0, skipped: 0 },
          contexts: { pass: 1, fail: 0, warning: 0, skipped: 0 },
          steps: { pass: 1, fail: 0, warning: 0, skipped: 0 },
        },
        specs: [{ result: "PASS", specId: "s1", description: "t", tests: [{ result: "PASS", testId: "t1", description: "t", contexts: [{ result: "PASS", contextId: "c1", platform: "linux", steps: [{ result: "PASS", stepId: "s1", goTo: "https://x.test", duration: 10 }] }] }] }],
      };
      // config.reporters set to ["html"] should produce an HTML output even
      // when options.reporters is omitted.
      const results = await outputResults(
        { reporters: ["html"] },
        tmpDir,
        sampleResults,
        { command: "runTests" }
      );
      expect(results[0]).to.match(/\.html$/);
      expect(fs.existsSync(results[0])).to.be.true;
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("outputResults: config.reporters takes precedence over options.reporters", async function () {
    const os = await import("node:os");
    const tmpDir = fs.mkdtempSync(path.join(os.default.tmpdir(), "dd-prio-reporters-"));
    try {
      const sampleResults = {
        reportId: "prio-test",
        summary: {
          specs: { pass: 1, fail: 0, warning: 0, skipped: 0 },
          tests: { pass: 1, fail: 0, warning: 0, skipped: 0 },
          contexts: { pass: 1, fail: 0, warning: 0, skipped: 0 },
          steps: { pass: 1, fail: 0, warning: 0, skipped: 0 },
        },
        specs: [{ result: "PASS", specId: "s1", description: "t", tests: [{ result: "PASS", testId: "t1", description: "t", contexts: [{ result: "PASS", contextId: "c1", platform: "linux", steps: [{ result: "PASS", stepId: "s1", goTo: "https://x.test", duration: 10 }] }] }] }],
      };
      // config says html-only, options says json-only — config wins.
      const results = await outputResults(
        { reporters: ["html"] },
        tmpDir,
        sampleResults,
        { command: "runTests", reporters: ["json"] }
      );
      expect(results[0]).to.match(/\.html$/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  // Test that config overrides are set correctly
  it("Config overrides are set correctly", async function () {
    // This test takes a bit longer
    this.timeout(5000);

    const configSets = [
      {
        // Input override
        args: ["node", "runTests.js", "--input", "input.spec.json"],
        expected: { input: [path.resolve(process.cwd(), "input.spec.json")] },
      },
      {
        // Input and logLevel overrides
        args: [
          "node",
          "runTests.js",
          "--input",
          "input.spec.json",
          "--logLevel",
          "debug",
        ],
        expected: {
          input: [path.resolve(process.cwd(), "input.spec.json")],
          logLevel: "debug",
        },
      },
      {
        // Input, logLevel, and setup overrides
        args: [
          "node",
          "runTests.js",
          "--input",
          "input.spec.json",
          "--logLevel",
          "debug",
        ],
        expected: {
          input: [path.resolve(process.cwd(), "input.spec.json")],
          logLevel: "debug",
        },
      },
      {
        // Referenced config without overrides
        args: ["node", "runTests.js", "--config", "./test/test-config.json"],
        expected: {
          input: process.cwd(),
          logLevel: "silent",
          recursive: true,
        },
      },
      {
        // Referenced config with overrides
        args: [
          "node",
          "runTests.js",
          "--config",
          "./test/test-config.json",
          "--input",
          "input.spec.json",
        ],
        expected: {
          input: [path.resolve(process.cwd(), "input.spec.json")],
          logLevel: "silent",
          recursive: true,
        },
      },
      {
        // Multiple inputs
        args: [
          "node",
          "runTests.js",
          "--config",
          "./test/test-config.json",
          "--input",
          "input.spec.json,anotherInput.spec.json",
        ],
        expected: {
          input: [
            path.resolve(process.cwd(), "input.spec.json"),
            path.resolve(process.cwd(), "anotherInput.spec.json"),
          ],
          outputDir: process.cwd(),
          recursive: true,
        },
      },
      {
        // allow-unsafe override
        args: [
          "node",
          "runTests.js",
          "--input",
          "input.spec.json",
          "--allow-unsafe",
        ],
        expected: {
          input: [path.resolve(process.cwd(), "input.spec.json")],
          allowUnsafeSteps: true,
        },
      },
    ];

    // Use process.stdout.write directly to force console output during tests
    console.log("\n===== CONFIG TEST RESULTS =====\n");

    // Use Promise.all with map instead of forEach to properly handle async operations
    await Promise.all(
      configSets.map(async (configSet, index) => {
        // Set config with the args
        console.log(
          `Config test ${index}: ${JSON.stringify(configSet, null, 2)}`
        );
        const configResult = await setConfig({ args: setArgs(configSet.args) });
        console.log(
          `Config result ${index}: ${JSON.stringify(configResult, null, 2)}\n`
        );
        // Deeply compare the config result with the expected result
        deepObjectExpect(configResult, configSet.expected);
      })
    );
    process.stdout.write("===== END CONFIG TEST RESULTS =====\n");
  });

  // Test that results output correctly.
  it("Results output correctly", async () => {
    // Output test-results.json, make sure it exists, and clean it up.
    const inputResultsPath = path.resolve("./test/test-results.json");
    const inputResultsJSON = require(inputResultsPath);
    const outputResultsPath = path.resolve("./test/output-test-results.json");
    // Check that input file exists
    expect(fs.existsSync(inputResultsPath)).to.equal(true);
    // Output results
    await outputResults({ reporters: ["json"] }, outputResultsPath, inputResultsJSON);
    // Check that output file exists
    expect(fs.existsSync(outputResultsPath)).to.equal(true);
    // Clean up
    fs.unlinkSync(outputResultsPath);
  });

  // Test environment variable config detection
  it("Config from DOC_DETECTIVE_CONFIG environment variable is loaded and merged", async function () {
    this.timeout(5000);

    // Save the original environment variable value
    const originalEnvConfig = process.env.DOC_DETECTIVE_CONFIG;

    try {
      // Ensure env override is not set for the default-value test
      delete process.env.DOC_DETECTIVE_CONFIG;

      // Test 1: Valid environment variable config without file config
      process.env.DOC_DETECTIVE_CONFIG = JSON.stringify({
        logLevel: "debug",
      });

      const config1 = await setConfig({
        args: setArgs(["node", "runTests.js"]),
      });
      expect(config1.logLevel).to.equal("debug");

      // Test 2: Environment variable config merged with file config (env var takes precedence)
      process.env.DOC_DETECTIVE_CONFIG = JSON.stringify({
        logLevel: "error",
      });

      const config2 = await setConfig({
        configPath: "./test/test-config.json",
        args: setArgs([
          "node",
          "runTests.js",
          "--config",
          "./test/test-config.json",
        ]),
      });
      // Environment variable should override file config
      expect(config2.logLevel).to.equal("error");
      // Check that other values from file config are preserved
      expect(config2.telemetry.send).to.equal(false);

      // Test 3: Environment variable config with command line args (args take precedence)
      process.env.DOC_DETECTIVE_CONFIG = JSON.stringify({
        logLevel: "warning",
        input: "env-input.json",
      });

      const config3 = await setConfig({
        args: setArgs([
          "node",
          "runTests.js",
          "--input",
          "cli-input.json",
          "--logLevel",
          "debug",
        ]),
      });
      // Command line args should override environment variable
      expect(config3.logLevel).to.equal("debug");
      expect(config3.input).to.deep.equal([
        path.resolve(process.cwd(), "cli-input.json"),
      ]);
    } finally {
      // Restore the original environment variable value
      if (originalEnvConfig !== undefined) {
        process.env.DOC_DETECTIVE_CONFIG = originalEnvConfig;
      } else {
        delete process.env.DOC_DETECTIVE_CONFIG;
      }
    }
  });

  // Test that false values for recursive and detectSteps are preserved
  it("Preserves false values for recursive and detectSteps config properties", async function () {
    this.timeout(5000);

    // Save original environment variable
    const originalEnvConfig = process.env.DOC_DETECTIVE_CONFIG;

    try {
      // Test 1: Default values when not specified (should be true)
      const config1 = await setConfig({
        args: setArgs(["node", "runTests.js"]),
      });
      expect(config1.recursive).to.equal(
        true,
        "recursive should default to true"
      );
      expect(config1.detectSteps).to.equal(
        true,
        "detectSteps should default to true"
      );

      // Test 2: Explicitly set to false in environment variable
      process.env.DOC_DETECTIVE_CONFIG = JSON.stringify({
        recursive: false,
        detectSteps: false,
      });

      const config2 = await setConfig({
        args: setArgs(["node", "runTests.js"]),
      });
      expect(config2.recursive).to.equal(
        false,
        "recursive should be false from env var"
      );
      expect(config2.detectSteps).to.equal(
        false,
        "detectSteps should be false from env var"
      );

      // Test 3: Explicitly set to true in environment variable
      process.env.DOC_DETECTIVE_CONFIG = JSON.stringify({
        recursive: true,
        detectSteps: true,
      });

      const config3 = await setConfig({
        args: setArgs(["node", "runTests.js"]),
      });
      expect(config3.recursive).to.equal(
        true,
        "recursive should be true from env var"
      );
      expect(config3.detectSteps).to.equal(
        true,
        "detectSteps should be true from env var"
      );

      // Test 4: Only one set to false
      process.env.DOC_DETECTIVE_CONFIG = JSON.stringify({
        recursive: false,
      });

      const config4 = await setConfig({
        args: setArgs(["node", "runTests.js"]),
      });
      expect(config4.recursive).to.equal(
        false,
        "recursive should be false from env var"
      );
      expect(config4.detectSteps).to.equal(
        true,
        "detectSteps should default to true"
      );

      // Test 5: Only detectSteps set to false
      process.env.DOC_DETECTIVE_CONFIG = JSON.stringify({
        detectSteps: false,
      });

      const config5 = await setConfig({
        args: setArgs(["node", "runTests.js"]),
      });
      expect(config5.recursive).to.equal(
        true,
        "recursive should default to true"
      );
      expect(config5.detectSteps).to.equal(
        false,
        "detectSteps should be false from env var"
      );
    } finally {
      // Restore the original environment variable value
      if (originalEnvConfig !== undefined) {
        process.env.DOC_DETECTIVE_CONFIG = originalEnvConfig;
      } else {
        delete process.env.DOC_DETECTIVE_CONFIG;
      }
    }
  });

  // Test that false values from config file are preserved
  it("Preserves false values for recursive and detectSteps from config file", async function () {
    this.timeout(5000);

    const testConfigDir = path.resolve("./test");

    // Create temporary config files for testing
    const configWithFalseValues = path.join(
      testConfigDir,
      "test-config-false-values.json"
    );
    const configWithTrueValues = path.join(
      testConfigDir,
      "test-config-true-values.json"
    );
    const configWithMixedValues = path.join(
      testConfigDir,
      "test-config-mixed-values.json"
    );

    try {
      // Create config file with both set to false
      fs.writeFileSync(
        configWithFalseValues,
        JSON.stringify(
          {
            recursive: false,
            detectSteps: false,
            logLevel: "silent",
          },
          null,
          2
        )
      );

      // Create config file with both set to true
      fs.writeFileSync(
        configWithTrueValues,
        JSON.stringify(
          {
            recursive: true,
            detectSteps: true,
            logLevel: "silent",
          },
          null,
          2
        )
      );

      // Create config file with mixed values
      fs.writeFileSync(
        configWithMixedValues,
        JSON.stringify(
          {
            recursive: false,
            detectSteps: true,
            logLevel: "silent",
          },
          null,
          2
        )
      );

      // Test 1: Config file with false values
      const config1 = await setConfig({
        configPath: configWithFalseValues,
        args: setArgs([
          "node",
          "runTests.js",
          "--config",
          configWithFalseValues,
        ]),
      });
      expect(config1.recursive).to.equal(
        false,
        "recursive should be false from config file"
      );
      expect(config1.detectSteps).to.equal(
        false,
        "detectSteps should be false from config file"
      );

      // Test 2: Config file with true values
      const config2 = await setConfig({
        configPath: configWithTrueValues,
        args: setArgs([
          "node",
          "runTests.js",
          "--config",
          configWithTrueValues,
        ]),
      });
      expect(config2.recursive).to.equal(
        true,
        "recursive should be true from config file"
      );
      expect(config2.detectSteps).to.equal(
        true,
        "detectSteps should be true from config file"
      );

      // Test 3: Config file with mixed values
      const config3 = await setConfig({
        configPath: configWithMixedValues,
        args: setArgs([
          "node",
          "runTests.js",
          "--config",
          configWithMixedValues,
        ]),
      });
      expect(config3.recursive).to.equal(
        false,
        "recursive should be false from config file"
      );
      expect(config3.detectSteps).to.equal(
        true,
        "detectSteps should be true from config file"
      );
    } finally {
      // Clean up temporary config files
      if (fs.existsSync(configWithFalseValues)) {
        fs.unlinkSync(configWithFalseValues);
      }
      if (fs.existsSync(configWithTrueValues)) {
        fs.unlinkSync(configWithTrueValues);
      }
      if (fs.existsSync(configWithMixedValues)) {
        fs.unlinkSync(configWithMixedValues);
      }
    }
  });

  // Test that environment variable overrides config file for recursive and detectSteps
  it("Environment variable overrides config file for recursive and detectSteps", async function () {
    this.timeout(5000);

    const testConfigDir = path.resolve("./test");
    const testConfigPath = path.join(
      testConfigDir,
      "test-config-override.json"
    );

    // Save original environment variable
    const originalEnvConfig = process.env.DOC_DETECTIVE_CONFIG;

    try {
      // Create config file with true values
      fs.writeFileSync(
        testConfigPath,
        JSON.stringify(
          {
            recursive: true,
            detectSteps: true,
            logLevel: "silent",
          },
          null,
          2
        )
      );

      // Set environment variable with false values
      process.env.DOC_DETECTIVE_CONFIG = JSON.stringify({
        recursive: false,
        detectSteps: false,
      });

      // Environment variable should override file config
      const config = await setConfig({
        configPath: testConfigPath,
        args: setArgs(["node", "runTests.js", "--config", testConfigPath]),
      });

      expect(config.recursive).to.equal(
        false,
        "recursive should be false from env var (overriding config file)"
      );
      expect(config.detectSteps).to.equal(
        false,
        "detectSteps should be false from env var (overriding config file)"
      );
      expect(config.logLevel).to.equal(
        "silent",
        "logLevel should be preserved from config file"
      );
    } finally {
      // Clean up
      if (fs.existsSync(testConfigPath)) {
        fs.unlinkSync(testConfigPath);
      }

      // Restore the original environment variable value
      if (originalEnvConfig !== undefined) {
        process.env.DOC_DETECTIVE_CONFIG = originalEnvConfig;
      } else {
        delete process.env.DOC_DETECTIVE_CONFIG;
      }
    }
  });
});

describe("--version", function () {
  it("prints unknown when its own package.json can't be found", function () {
    // Make ownVersion() come back undefined: drop its cache and fail every
    // package.json read until the walk gives up.
    _resetCacheForTests();
    const readFileSync = fs.readFileSync;
    const printed = [];
    fs.readFileSync = (p, ...rest) => {
      if (String(p).endsWith("package.json")) throw new Error("no package.json");
      return readFileSync(p, ...rest);
    };
    try {
      const program = buildProgram({ runTests: () => {} });
      program.configureOutput({ writeOut: (s) => printed.push(s) });
      // exitOverride() turns commander's exit after printing into a throw.
      expect(() => program.parse(["--version"], { from: "user" })).to.throw();
    } finally {
      fs.readFileSync = readFileSync;
      _resetCacheForTests();
    }
    expect(printed).to.deep.equal(["unknown\n"]);
  });
});

describe("own package.json edge cases", function () {
  // Serve `pkg` (or a read failure, for null) in place of doc-detective's own
  // package.json while `run` runs, with ownVersion()'s cache dropped around it.
  function withOwnPackage(pkg, run) {
    const own = path.resolve("package.json");
    _resetCacheForTests();
    const readFileSync = fs.readFileSync;
    fs.readFileSync = (p, ...rest) => {
      if (pkg === null && String(p).endsWith("package.json")) throw new Error("no package.json");
      if (pkg !== null && path.resolve(String(p)) === own) return JSON.stringify(pkg);
      return readFileSync(p, ...rest);
    };
    try {
      return run();
    } finally {
      fs.readFileSync = readFileSync;
      _resetCacheForTests();
    }
  }

  it("sets DOC_DETECTIVE_META's dist_version to unknown when its own package.json can't be found", function () {
    const meta = process.env.DOC_DETECTIVE_META;
    delete process.env.DOC_DETECTIVE_META;
    try {
      withOwnPackage(null, () => setMeta());
      expect(JSON.parse(process.env.DOC_DETECTIVE_META).dist_version).to.equal("unknown");
    } finally {
      if (meta === undefined) delete process.env.DOC_DETECTIVE_META;
      else process.env.DOC_DETECTIVE_META = meta;
    }
  });

  it("reports installed doc-detective-* packages when its package.json has no devDependencies", function () {
    const data = withOwnPackage({ name: "doc-detective", version: "9.9.9", dependencies: {} }, () => getVersionData());
    expect(data.error).to.equal(undefined);
    expect(data.main["doc-detective"].version).to.equal("9.9.9");
    expect(data.dependencies["doc-detective-common"].expected).to.equal("not specified in main package");
  });
});

describe("appendQueryParams", function () {
  it("returns URL unchanged when params is undefined, null, or empty", function () {
    const url = "https://example.com/foo";
    expect(appendQueryParams(url, undefined)).to.equal(url);
    expect(appendQueryParams(url, null)).to.equal(url);
    expect(appendQueryParams(url, {})).to.equal(url);
  });

  it("returns URL unchanged when params is an array (defensive)", function () {
    const url = "https://example.com/foo";
    expect(appendQueryParams(url, ["a", "b"])).to.equal(url);
  });

  it("appends params with ? when URL has no existing query string", function () {
    const out = appendQueryParams("https://example.com/foo", {
      a: "1",
      b: "two",
    });
    const qs = new URLSearchParams(out.split("?")[1]);
    expect(out.startsWith("https://example.com/foo?")).to.equal(true);
    expect(qs.get("a")).to.equal("1");
    expect(qs.get("b")).to.equal("two");
  });

  it("appends params with & when URL already has a query string", function () {
    const out = appendQueryParams("https://example.com/foo?x=0", { a: "1" });
    expect(out).to.equal("https://example.com/foo?x=0&a=1");
  });

  it("replaces existing query-string keys rather than duplicating them", function () {
    const out = appendQueryParams("https://example.com/p?token=old&keep=yes", {
      token: "new",
    });
    const qs = new URLSearchParams(out.split("?")[1]);
    expect(qs.getAll("token")).to.deep.equal(["new"]);
    expect(qs.get("keep")).to.equal("yes");
  });

  it("preserves the existing query-string verbatim when there is no key collision", function () {
    // URLSearchParams round-tripping would normalize `+` for spaces and
    // percent-encode `:` / `,` — that breaks signed URLs and strict
    // backends. When no key collides, we append raw to the existing query.
    const out = appendQueryParams(
      "https://example.com/p?sig=abc:123,xyz&q=hello+world",
      { token: "new" }
    );
    expect(out).to.equal(
      "https://example.com/p?sig=abc:123,xyz&q=hello+world&token=new"
    );
  });

  it("on collision, replaces only the colliding key and keeps non-colliding pairs verbatim", function () {
    // Same signed-URL shape as the no-collision test, but now there's
    // also a colliding `token=old`. Only that segment should be dropped;
    // `sig=abc:123,xyz` and `q=hello+world` must come through untouched.
    const out = appendQueryParams(
      "https://example.com/p?sig=abc:123,xyz&token=old&q=hello+world",
      { token: "new" }
    );
    expect(out).to.equal(
      "https://example.com/p?sig=abc:123,xyz&q=hello+world&token=new"
    );
  });

  it("inserts params before a URL fragment (not inside it)", function () {
    const out = appendQueryParams("https://example.com/p#section", {
      token: "t",
    });
    expect(out).to.equal("https://example.com/p?token=t#section");
  });

  it("preserves existing query AND fragment when appending", function () {
    const out = appendQueryParams("https://example.com/p?x=1#section", {
      token: "t",
    });
    const [base, rest] = out.split("?");
    const [qs, frag] = rest.split("#");
    expect(base).to.equal("https://example.com/p");
    const params = new URLSearchParams(qs);
    expect(params.get("x")).to.equal("1");
    expect(params.get("token")).to.equal("t");
    expect(frag).to.equal("section");
  });

  it("URL-encodes special characters in values", function () {
    const out = appendQueryParams("https://example.com/", {
      q: "hello world&=?",
    });
    const qs = new URLSearchParams(out.split("?")[1]);
    expect(qs.get("q")).to.equal("hello world&=?");
  });

  it("coerces non-string values to strings", function () {
    const out = appendQueryParams("https://example.com/", {
      n: 42,
      b: true,
    });
    const qs = new URLSearchParams(out.split("?")[1]);
    expect(qs.get("n")).to.equal("42");
    expect(qs.get("b")).to.equal("true");
  });

  it("drops entries whose values are null or undefined", function () {
    const out = appendQueryParams("https://example.com/", {
      keep: "yes",
      drop1: null,
      drop2: undefined,
    });
    const qs = new URLSearchParams(out.split("?")[1]);
    expect(qs.get("keep")).to.equal("yes");
    expect(qs.has("drop1")).to.equal(false);
    expect(qs.has("drop2")).to.equal(false);
  });
});

describe("terminalReporter zero-tests-ran warning", function () {
  // Capture console.log into a buffer for assertions.
  async function runReporter(config, results) {
    const captured = [];
    const original = console.log;
    console.log = (...args) => {
      captured.push(args.map(String).join(" "));
    };
    try {
      await reporters.terminalReporter(config, ".", results, {});
    } finally {
      console.log = original;
    }
    return captured;
  }

  function makeResults(testCounts, options = {}) {
    return {
      reportId: "no-tests-test",
      summary: {
        specs: options.specs ?? { pass: 0, fail: 0, warning: 0, skipped: 0 },
        tests: testCounts,
        contexts: { pass: 0, fail: 0, warning: 0, skipped: 0 },
        steps: { pass: 0, fail: 0, warning: 0, skipped: 0 },
      },
      specs: [],
    };
  }

  it("prints a 'No tests were run' warning when totalTests === 0", async function () {
    const results = makeResults({ pass: 0, fail: 0, warning: 0, skipped: 0 });
    const captured = await runReporter({}, results);
    const joined = captured.join("\n");
    expect(joined).to.include("No tests were run");
  });

  it("includes a filter hint when config has filters and totalTests === 0", async function () {
    const results = makeResults({ pass: 0, fail: 0, warning: 0, skipped: 0 });
    const captured = await runReporter({ testFilter: ["foo"] }, results);
    const joined = captured.join("\n");
    expect(joined).to.include("No tests were run");
    expect(joined).to.include("filters");
    expect(joined).to.include('"foo"');
  });

  it("does NOT print the no-tests warning when at least one test ran", async function () {
    const results = makeResults({ pass: 1, fail: 0, warning: 0, skipped: 0 });
    const captured = await runReporter({}, results);
    const joined = captured.join("\n");
    expect(joined).to.not.include("No tests were run");
  });

  it("prints the no-tests warning when results is null (early-bail path)", async function () {
    const captured = await runReporter({}, null);
    const joined = captured.join("\n");
    expect(joined).to.include("No tests were run");
    expect(joined).to.include("Check that the input paths contain testable content");
  });

  it("does NOT print the success celebration on zero-test runs", async function () {
    // Regression: the reporter previously printed both "No tests were run"
    // and the green "🎉 All items passed!" banner for empty runs because the
    // success branch only checked !hasFailures && !allSpecsSkipped. Both are
    // true for an empty run, so it would fall through. Gate on totalTests>0.
    const results = makeResults({ pass: 0, fail: 0, warning: 0, skipped: 0 });
    const captured = await runReporter({}, results);
    const joined = captured.join("\n");
    expect(joined).to.include("No tests were run");
    expect(joined).to.not.include("All items passed");
  });
});

describe("runSpecs filter short-circuit", function () {
  // When filters exclude every spec, runSpecs should return the empty-
  // summary shape promptly, without entering the spec-iteration loop or
  // doing any per-context driver work. Mirrors the runViaApi short-circuit
  // — both run paths must behave the same way on a fully-filtered run.
  let runSpecs;
  before(async function () {
    ({ runSpecs } = await import("../dist/core/tests.js"));
  });

  it("returns an empty summary when filters exclude every spec", async function () {
    this.timeout(5000);
    const resolvedTests = {
      config: { testFilter: ["nope"], logLevel: "silent" },
      specs: [
        {
          specId: "s1",
          tests: [{ testId: "t1", contexts: [] }],
        },
      ],
    };
    const result = await runSpecs({ resolvedTests });
    expect(result).to.exist;
    expect(result.specs).to.deep.equal([]);
    expect(result.summary.tests.pass).to.equal(0);
    expect(result.summary.tests.fail).to.equal(0);
    expect(result.summary.tests.warning).to.equal(0);
    expect(result.summary.tests.skipped).to.equal(0);
    expect(result.summary.specs.pass).to.equal(0);
    // Run metadata is present even when nothing ran (ADR 01163).
    expect(new Date(result.startedAt).toISOString()).to.equal(result.startedAt);
    expect(result.environment.nodeVersion).to.equal(process.versions.node);
  });
});

describe("runViaApi filter short-circuit", function () {
  // Avoid spinning up axios. When the filter excludes every spec, runViaApi
  // must NOT make an HTTP request — it must return the empty-summary shape
  // so the rest of the pipeline (reporter, telemetry) treats it as a clean
  // empty run. This test only exercises the short-circuit path; the cross-
  // wire to selectSpecsForRun is covered by that helper's own tests.
  let runViaApi;
  before(async function () {
    ({ runViaApi } = await import("../dist/core/tests.js"));
  });

  it("returns an empty summary without making any HTTP request when filters exclude every spec", async function () {
    const resolvedTests = {
      config: { testFilter: ["nope"] },
      specs: [
        {
          specId: "s1",
          tests: [{ testId: "t1" }],
        },
      ],
    };
    const result = await runViaApi({ resolvedTests, apiKey: "fake-key" });
    expect(result).to.exist;
    expect(result.specs).to.deep.equal([]);
    expect(result.summary.tests.pass).to.equal(0);
    expect(result.summary.tests.fail).to.equal(0);
    // Run metadata matches runSpecs' short-circuit (ADR 01163).
    expect(new Date(result.startedAt).toISOString()).to.equal(result.startedAt);
    expect(result.environment.nodeVersion).to.equal(process.versions.node);
  });

  // ADR 01186: an API failure throws instead of resolving `{status, error}`,
  // which reporters would have treated as a report.
  describe("failures", function () {
    let server;
    let previousUrl;
    const serve = (handler) =>
      new Promise((resolve) => {
        server = http.createServer(handler).listen(0, "127.0.0.1", () => {
          process.env.DOC_DETECTIVE_API_URL = `http://127.0.0.1:${server.address().port}`;
          resolve();
        });
      });
    beforeEach(function () {
      previousUrl = process.env.DOC_DETECTIVE_API_URL;
    });
    afterEach(function () {
      if (previousUrl === undefined) delete process.env.DOC_DETECTIVE_API_URL;
      else process.env.DOC_DETECTIVE_API_URL = previousUrl;
      server?.close();
      server = undefined;
    });
    const resolvedTests = { config: {}, specs: [{ specId: "s1", tests: [{ testId: "t1" }] }] };

    it("throws when the API refuses the run", async function () {
      await serve((req, res) => {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "bad key" }));
      });
      let error;
      await runViaApi({ resolvedTests, apiKey: "fake-key" }).catch((e) => (error = e));
      expect(error?.message).to.equal(
        "Couldn't run tests through the Doc Detective API: creating the run returned HTTP 401 (bad key)."
      );
    });

    it("throws when the API's report isn't JSON", async function () {
      await serve((req, res) => {
        res.writeHead(req.url === "/runs" ? 201 : 200, { "Content-Type": "application/json" });
        if (req.url === "/runs") return res.end(JSON.stringify({ run: { runId: "r1" } }));
        if (req.url === "/runs/r1/start") return res.end("{}");
        res.end(JSON.stringify({ status: "completed", report: "not json" }));
      });
      let error;
      await runViaApi({ resolvedTests, apiKey: "fake-key" }).catch((e) => (error = e));
      expect(error?.message).to.equal("Couldn't run tests through the Doc Detective API: its report isn't valid JSON.");
    });

    // runTests already filtered and sharded the slice (ADR 01275).
    it("sends a presharded slice as is, without filtering it again", async function () {
      await serve((req, res) => {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "bad key" }));
      });
      const specs = [{ specId: "s1", tests: [{ testId: "t1" }] }];
      const sliced = { config: { specFilter: ["^elsewhere$"] }, specs };
      const shard = { index: 1, total: 2, specs: 1, runSpecs: 2, specKeys: ["s1.json#s1"], specDigests: [""], runKey: "a".repeat(64) };
      const lines = [];
      const original = process.stderr.write;
      process.stderr.write = (chunk) => {
        lines.push(String(chunk));
        return true;
      };
      let error;
      try {
        await runViaApi({ resolvedTests: sliced, apiKey: "fake-key", sharded: { specs, shard } }).catch((e) => (error = e));
      } finally {
        process.stderr.write = original;
      }
      // It reached the API, and said nothing about filters.
      expect(error?.message).to.equal(
        "Couldn't run tests through the Doc Detective API: creating the run returned HTTP 401 (bad key)."
      );
      expect(lines.join("")).to.not.include("matched the configured filters");
    });

    it("throws when the API can't be reached", async function () {
      await serve((req, res) => res.end());
      await new Promise((resolve) => server.close(resolve));
      let error;
      await runViaApi({ resolvedTests, apiKey: "fake-key" }).catch((e) => (error = e));
      expect(error?.message).to.match(/^Couldn't run tests through the Doc Detective API: couldn't reach it \(\w+\)\.$/);
    });
  });
});

describe("parseShard (ADR 01275)", function () {
  it("parses `<index>/<total>`", function () {
    expect(parseShard("2/4")).to.deep.equal({ index: 2, total: 4 });
    expect(parseShard("1/1")).to.deep.equal({ index: 1, total: 1 });
  });

  it("throws the ADR's message when index is above total", function () {
    expect(() => parseShard("5/4")).to.throw(
      "Couldn't start the run: `shard` index 5 is above its total, 4. Set `shard` to a value from `1/4` to `4/4`."
    );
  });

  it("throws a Couldn't message for numbers past the safe-integer range", function () {
    for (const value of ["9007199254740993/9007199254740992", `1/${"9".repeat(309)}`]) {
      expect(() => parseShard(value), value).to.throw(
        `Couldn't start the run: \`shard\` must use whole numbers up to 9007199254740991, not \`${value}\`.`
      );
    }
  });

  it("throws a Couldn't message for a malformed value", function () {
    for (const value of ["2-4", "0/4", "/4", "", 2]) {
      expect(() => parseShard(value), JSON.stringify(value)).to.throw(/^Couldn't start the run: `shard` must be `<index>\/<total>`/);
    }
  });
});

describe("shardConfigKey (ADR 01276)", function () {
  const base = (root) => ({
    input: path.join(root, "docs"),
    beforeAll: [path.join(root, "setup.spec.json")],
    retries: 1,
    origin: "https://example.com",
  });

  it("ignores per-shard and per-machine keys and the checkout's path", function () {
    const a = shardConfigKey({ ...base("/work/a"), shard: "1/3", output: "one.json", outputDir: "/work/a/out", reporters: ["terminal"], configId: "x", configPath: "/work/a/config.json", logLevel: "info", concurrentRunners: 1, environment: { platform: "linux" } }, "/work/a");
    const b = shardConfigKey({ ...base("/elsewhere/b"), shard: "2/3", output: "two.json", outputDir: "/tmp/out", reporters: ["json"], configId: "y", configPath: "/x/config.json", logLevel: "debug", concurrentRunners: 4, environment: { platform: "win32" } }, "/elsewhere/b");
    expect(a).to.match(/^[0-9a-f]{64}$/);
    expect(a).to.equal(b);
  });

  it("ignores key order", function () {
    const config = base("/w");
    const reversed = Object.fromEntries(Object.entries(config).reverse());
    expect(shardConfigKey(config, "/w")).to.equal(shardConfigKey(reversed, "/w"));
  });

  it("changes with any key that changes what a spec does", function () {
    const key = shardConfigKey(base("/w"), "/w");
    for (const change of [{ retries: 2 }, { origin: "https://other.example" }, { beforeAll: ["/w/other.spec.json"] }, { runOn: [{ platforms: ["linux"] }] }]) {
      expect(shardConfigKey({ ...base("/w"), ...change }, "/w"), JSON.stringify(change)).to.not.equal(key);
    }
  });
});

describe("selectShard (ADR 01275)", function () {
  const main = (n) =>
    Array.from({ length: n }, (_, i) => ({ specId: `spec-${String(i).padStart(2, "0")}`, contentPath: `/docs/${i}.md`, tests: [] }));
  const ids = (specs) => specs.map((s) => s.specId).sort();
  const shuffle = (list) => list.map((v, i) => [((i * 7919) % 13) + i / 100, v]).sort((a, b) => a[0] - b[0]).map(([, v]) => v);

  it("partitions main specs disjointly and completely, with sizes within one", function () {
    for (const n of [0, 1, 2, 5, 7]) {
      const specs = main(n);
      for (let total = 1; total <= n + 2; total++) {
        const slices = [];
        for (let index = 1; index <= total; index++) {
          const result = selectShard(specs, { index, total });
          // Every spec here is main-phase, so the slice is all of `specs`.
          expect(result.mainCount).to.equal(result.specs.length);
          expect(result.runSpecs).to.equal(n);
          slices.push(ids(result.specs));
        }
        const all = slices.flat();
        expect(new Set(all).size, `n=${n} total=${total}`).to.equal(all.length);
        expect(all.sort()).to.deep.equal(ids(specs));
        const sizes = slices.map((s) => s.length);
        expect(Math.max(...sizes) - Math.min(...sizes)).to.be.at.most(1);
      }
    }
  });

  it("doesn't depend on input order", function () {
    const specs = main(9);
    for (let index = 1; index <= 4; index++) {
      expect(ids(selectShard(shuffle(specs), { index, total: 4 }).specs)).to.deep.equal(
        ids(selectShard(specs, { index, total: 4 }).specs)
      );
    }
  });

  it("deals specs out by `specId` order", function () {
    const specs = [{ specId: "c" }, { specId: "a" }, { specId: "b" }];
    // The slice keeps input order; membership follows `specId` order.
    expect(selectShard(specs, { index: 1, total: 2 }).specs.map((s) => s.specId)).to.deep.equal(["c", "a"]);
    expect(selectShard(specs, { index: 2, total: 2 }).specs.map((s) => s.specId)).to.deep.equal(["b"]);
  });

  it("breaks `specId` ties by absolute source path", function () {
    const specs = [
      { specId: "same", contentPath: "/z.md" },
      { specId: "same", contentPath: "/a.md" },
    ];
    expect(selectShard(specs, { index: 1, total: 2 }).specs[0].contentPath).to.equal("/a.md");
    expect(selectShard(specs, { index: 2, total: 2 }).specs[0].contentPath).to.equal("/z.md");
  });

  it("breaks a remote spec's `specId` tie by its download, not its per-run copy", function () {
    // Each run copies a download into a random folder, so two machines can
    // order the copies either way. The download's name is the same on both.
    const machine = (copyA, copyB) => {
      const remoteFiles = new Map([
        [path.resolve(copyA), path.resolve("/dl/1111_a.md")],
        [path.resolve(copyB), path.resolve("/dl/2222_b.md")],
      ]);
      const specs = [
        { specId: "same", contentPath: copyA, source: "a" },
        { specId: "same", contentPath: copyB, source: "b" },
      ];
      return [specs, remoteFiles];
    };
    for (const [specs, remoteFiles] of [machine("/tmp/x1/a.md", "/tmp/x2/b.md"), machine("/tmp/x9/a.md", "/tmp/x0/b.md")]) {
      for (const order of [specs, [...specs].reverse()]) {
        expect(selectShard(order, { index: 1, total: 2 }, remoteFiles).specs[0].source).to.equal("a");
        expect(selectShard(order, { index: 2, total: 2 }, remoteFiles).specs[0].source).to.equal("b");
      }
    }
  });

  it("keys each main spec by its cwd-relative source and `specId`", function () {
    const specs = [
      { specId: "b", contentPath: path.resolve("docs", "b.md") },
      { specId: "a", contentPath: path.resolve("docs", "a.md") },
      { specId: "inline" },
      { specId: "setup", contentPath: path.resolve("setup.md"), _phase: "beforeAll" },
    ];
    expect(selectShard(specs, { index: 1, total: 2 }).specKeys).to.deep.equal(["docs/a.md#a", "#inline"]);
    expect(selectShard(specs, { index: 2, total: 2 }).specKeys).to.deep.equal(["docs/b.md#b"]);
  });

  it("keys a spec by its own file, not the page its `contentPath` names", function () {
    const page = path.resolve("docs", "page.md");
    const specs = [
      { specId: "same", contentPath: page, _specFile: path.resolve("specs", "one.spec.json") },
      { specId: "same", contentPath: page, _specFile: path.resolve("specs", "two.spec.json") },
    ];
    const keys = [1, 2].flatMap((index) => selectShard(specs, { index, total: 2 }).specKeys);
    expect(keys.sort()).to.deep.equal(["specs/one.spec.json#same", "specs/two.spec.json#same"]);
  });

  it("reports each spec's digest beside its key, and folds it into `runKey`", function () {
    const spec = (digest) => [{ specId: "a", _specFile: path.resolve("a.spec.json"), _specDigest: digest }];
    const one = selectShard(spec("d1"), { index: 1, total: 1 });
    expect(one.specDigests).to.deep.equal(["d1"]);
    const sha = (value) => require("node:crypto").createHash("sha256").update(JSON.stringify(value)).digest("hex");
    expect(one.runKey).to.equal(sha([["a.spec.json#a", "d1"]]));
    expect(selectShard(spec("d2"), { index: 1, total: 1 }).runKey).to.not.equal(one.runKey);
    expect(selectShard([{ specId: "x" }], { index: 1, total: 1 }).specDigests).to.deep.equal([""]);
  });

  it("digests an unreadable spec file as empty, and says why at debug level", function () {
    const missing = path.resolve("no-such-dir", "missing.spec.json");
    const lines = [];
    const original = process.stderr.write;
    process.stderr.write = (chunk) => {
      lines.push(String(chunk));
      return true;
    };
    let digest;
    try {
      expect(specFileDigest(missing)).to.equal("");
      digest = specFileDigest(missing, { logLevel: "debug" });
    } finally {
      process.stderr.write = original;
    }
    expect(digest).to.equal("");
    expect(lines.join("")).to.include(`Couldn't read \`${missing}\` for its content digest, so its digest is empty: it doesn't exist.`);
  });

  it("keys a remote spec by its download's name", function () {
    const copy = path.resolve("/tmp/x1/a.md");
    const remoteFiles = new Map([[copy, path.resolve("/dl/1111_a.md")]]);
    expect(selectShard([{ specId: "a", contentPath: copy }], { index: 1, total: 1 }, remoteFiles).specKeys).to.deep.equal([
      "1111_a.md#a",
    ]);
  });

  it("gives every shard the same `runKey`: the SHA-256 of the run's sorted keys and digests", function () {
    const specs = main(5).map((spec) => ({ ...spec, contentPath: path.resolve(spec.contentPath.slice(1)) }));
    const all = specs.map((spec) => `${spec.contentPath.slice(process.cwd().length + 1).split(path.sep).join("/")}#${spec.specId}`).sort();
    // Specs without a file have an empty digest.
    const expected = require("node:crypto").createHash("sha256").update(JSON.stringify(all.map((key) => [key, ""]))).digest("hex");
    for (let index = 1; index <= 3; index++) {
      expect(selectShard(specs, { index, total: 3 }).runKey).to.equal(expected);
    }
    expect(selectShard(specs.slice(1), { index: 1, total: 3 }).runKey).to.not.equal(expected);
    expect(selectShard([], { index: 1, total: 3 }).runKey).to.equal(
      require("node:crypto").createHash("sha256").update("[]").digest("hex")
    );
  });

  it("keeps setup and teardown specs on every shard, in place", function () {
    const specs = [
      { specId: "setup", _phase: "beforeAll" },
      { specId: "legacy", _phase: "beforeAny" },
      ...main(3),
      { specId: "teardown", _phase: "afterAll" },
    ];
    for (let index = 1; index <= 5; index++) {
      const { specs: out, mainCount, runSpecs } = selectShard(specs, { index, total: 5 });
      expect(out.map((s) => s.specId)).to.include.members(["setup", "legacy", "teardown"]);
      expect(out[0].specId).to.equal("setup");
      expect(out[out.length - 1].specId).to.equal("teardown");
      expect(runSpecs).to.equal(3);
      expect(mainCount).to.equal(index <= 3 ? 1 : 0);
    }
  });
});

describe("phaseOf", function () {
  it("maps `beforeAny` to `beforeAll` and anything unknown to `main`", function () {
    expect(phaseOf({ _phase: "beforeAll" })).to.equal("beforeAll");
    expect(phaseOf({ _phase: "beforeAny" })).to.equal("beforeAll");
    expect(phaseOf({ _phase: "afterAll" })).to.equal("afterAll");
    expect(phaseOf({ _phase: "__proto__" })).to.equal("main");
    expect(phaseOf({ _phase: "BEFOREANY" })).to.equal("main");
    expect(phaseOf(undefined)).to.equal("main");
  });
});

describe("selectSpecsForRun", function () {
  function fixture() {
    return [
      {
        specId: "auth-spec",
        description: "Auth flows",
        tests: [
          { testId: "login-smoke", description: "Login" },
          { testId: "logout", description: "Logout" },
        ],
      },
      {
        specId: "billing-spec",
        description: "Billing",
        tests: [
          { testId: "invoice-smoke", description: "Invoice" },
          { testId: "refund", description: "Refund" },
        ],
      },
    ];
  }

  it("returns the input unchanged when no filters are configured", function () {
    const specs = fixture();
    const out = selectSpecsForRun(specs, {});
    expect(out).to.equal(specs);
  });

  it("keeps only specs whose specId matches specFilter", function () {
    const out = selectSpecsForRun(fixture(), { specFilter: ["^auth"] });
    expect(out).to.have.length(1);
    expect(out[0].specId).to.equal("auth-spec");
    // All tests of the matching spec are preserved.
    expect(out[0].tests.map((t) => t.testId)).to.deep.equal(["login-smoke", "logout"]);
  });

  it("keeps only tests whose testId matches testFilter", function () {
    const out = selectSpecsForRun(fixture(), { testFilter: ["smoke"] });
    expect(out).to.have.length(2);
    expect(out[0].tests.map((t) => t.testId)).to.deep.equal(["login-smoke"]);
    expect(out[1].tests.map((t) => t.testId)).to.deep.equal(["invoice-smoke"]);
  });

  it("drops specs with zero matching tests", function () {
    const out = selectSpecsForRun(fixture(), { testFilter: ["login"] });
    expect(out).to.have.length(1);
    expect(out[0].specId).to.equal("auth-spec");
    expect(out[0].tests.map((t) => t.testId)).to.deep.equal(["login-smoke"]);
  });

  it("applies specFilter and testFilter together (AND)", function () {
    const out = selectSpecsForRun(fixture(), {
      specFilter: ["billing"],
      testFilter: ["refund"],
    });
    expect(out).to.have.length(1);
    expect(out[0].specId).to.equal("billing-spec");
    expect(out[0].tests.map((t) => t.testId)).to.deep.equal(["refund"]);
  });

  it("returns an empty array when filters exclude everything", function () {
    const out = selectSpecsForRun(fixture(), { testFilter: ["nope"] });
    expect(out).to.deep.equal([]);
  });

  it("does not mutate the input specs", function () {
    const specs = fixture();
    const snapshot = JSON.parse(JSON.stringify(specs));
    selectSpecsForRun(specs, { testFilter: ["login"] });
    expect(specs).to.deep.equal(snapshot);
  });
});

describe("filter helper", function () {
  describe("compileFilter", function () {
    it("returns [] for undefined", function () {
      expect(compileFilter(undefined)).to.deep.equal([]);
    });

    it("returns [] for an empty array", function () {
      expect(compileFilter([])).to.deep.equal([]);
    });

    it("returns [] for a non-array (defensive)", function () {
      expect(compileFilter("foo")).to.deep.equal([]);
    });

    it("compiles a single pattern into a case-insensitive regex", function () {
      const out = compileFilter(["foo"]);
      expect(out).to.have.length(1);
      expect(out[0]).to.be.instanceOf(RegExp);
      expect(out[0].flags).to.include("i");
      expect(out[0].source).to.equal("foo");
    });

    it("drops empty / non-string entries while keeping the rest", function () {
      const out = compileFilter(["foo", "", "bar"]);
      expect(out).to.have.length(2);
      expect(out[0].source).to.equal("foo");
      expect(out[1].source).to.equal("bar");
    });

    it("trims surrounding whitespace from each pattern", function () {
      // Config / env-var paths skip the CLI trim, so a value like " foo "
      // would otherwise compile into a regex that requires literal spaces.
      // Keep behavior consistent with the CLI's comma-split-and-trim.
      const out = compileFilter(["  foo  ", "\tbar\n"]);
      expect(out).to.have.length(2);
      expect(out[0].source).to.equal("foo");
      expect(out[1].source).to.equal("bar");
    });

    it("drops whitespace-only entries entirely", function () {
      // A bare "   " would otherwise compile to /   /i and match almost
      // anything containing whitespace — not a useful filter.
      const out = compileFilter(["foo", "   ", "\t\n"]);
      expect(out).to.have.length(1);
      expect(out[0].source).to.equal("foo");
    });
  });

  describe("matchesFilter", function () {
    it("returns true when no filters are configured", function () {
      expect(matchesFilter("anything", [])).to.equal(true);
    });

    it("returns true on a literal id substring match", function () {
      expect(matchesFilter("login-test", compileFilter(["login"]))).to.equal(true);
    });

    it("matches case-insensitively", function () {
      expect(matchesFilter("LOGIN-test", compileFilter(["login"]))).to.equal(true);
    });

    it("returns false when no entry matches", function () {
      expect(matchesFilter("xyz", compileFilter(["abc"]))).to.equal(false);
    });

    it("returns false when the id is undefined and a filter is active", function () {
      expect(matchesFilter(undefined, compileFilter(["abc"]))).to.equal(false);
    });

    it("returns true when any entry of a multi-pattern filter matches", function () {
      expect(matchesFilter("smoke-1", compileFilter(["nope", "smoke"]))).to.equal(true);
    });
  });
});

// Deeply compares two objects
function deepObjectExpect(actual, expected) {
  // Check that actual has all the keys of expected
  Object.entries(expected).forEach(([key, value]) => {
    // Make sure the property exists in actual
    expect(actual).to.have.property(key);

    // If value is null, check directly
    if (value === null) {
      expect(actual[key]).to.equal(null);
    }
    // If value is an array, check each item
    else if (Array.isArray(value)) {
      expect(Array.isArray(actual[key])).to.equal(
        true,
        `Expected ${key} to be an array. Expected: ${expected[key]}. Actual: ${actual[key]}.`
      );
      expect(actual[key].length).to.equal(
        value.length,
        `Expected ${key} array to have length ${value.length}. Actual: ${actual[key].length}`
      );

      // Check each array item
      value.forEach((item, index) => {
        if (typeof item === "object" && item !== null) {
          deepObjectExpect(actual[key][index], item);
        } else {
          expect(actual[key][index]).to.equal(item);
        }
      });
    }
    // If value is an object but not null, recursively check it
    else if (typeof value === "object") {
      deepObjectExpect(actual[key], expected[key]);
    }
    // Otherwise, check that the value is correct
    else {
      const expectedObject = {};
      expectedObject[key] = value;
      expect(actual).to.deep.include(expectedObject);
    }
  });
}

describe("serializeBrowserResult", function () {
  it("passes strings through unchanged", function () {
    expect(serializeBrowserResult("hello")).to.equal("hello");
    expect(serializeBrowserResult("")).to.equal("");
  });

  it("JSON-serializes objects and arrays", function () {
    expect(serializeBrowserResult({ a: 1, b: "x" })).to.equal('{"a":1,"b":"x"}');
    expect(serializeBrowserResult([1, 2, 3])).to.equal("[1,2,3]");
  });

  it("serializes numbers, booleans, and null", function () {
    expect(serializeBrowserResult(42)).to.equal("42");
    expect(serializeBrowserResult(true)).to.equal("true");
    expect(serializeBrowserResult(null)).to.equal("null");
  });

  it("preserves non-JSON primitives (NaN, Infinity) rather than coercing to null", function () {
    expect(serializeBrowserResult(NaN)).to.equal("NaN");
    expect(serializeBrowserResult(Infinity)).to.equal("Infinity");
    expect(serializeBrowserResult(-Infinity)).to.equal("-Infinity");
  });

  it("falls back to String() for undefined and unserializable values", function () {
    expect(serializeBrowserResult(undefined)).to.equal("undefined");
    const circular = {};
    circular.self = circular;
    expect(serializeBrowserResult(circular)).to.equal("[object Object]");
  });
});

describe("matchesExpectedOutput", function () {
  it("matches a literal substring", function () {
    expect(matchesExpectedOutput("hello world", "lo wo")).to.equal(true);
    expect(matchesExpectedOutput("hello world", "absent")).to.equal(false);
  });

  it("matches a /regex/ pattern", function () {
    expect(matchesExpectedOutput("https://example.com", "/^https?:\\/\\//")).to.equal(
      true
    );
    expect(matchesExpectedOutput("ftp://example.com", "/^https?:\\/\\//")).to.equal(
      false
    );
  });

  it("treats a plain string with no surrounding slashes as a substring", function () {
    expect(matchesExpectedOutput("a.b.c", "a.b.c")).to.equal(true);
    expect(matchesExpectedOutput("axbxc", "a.b.c")).to.equal(false);
  });

  it("returns false (no throw) for a malformed /regex/ pattern", function () {
    expect(() => matchesExpectedOutput("anything", "/(unclosed/")).to.not.throw();
    expect(matchesExpectedOutput("anything", "/(unclosed/")).to.equal(false);
  });
});
