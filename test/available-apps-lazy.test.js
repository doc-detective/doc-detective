// Browser/driver detection (getAvailableApps) runs only for runs that can use
// it (ADR 01133). A shell/HTTP-only run skips the @puppeteer/browsers load,
// the browser-cache scan, and the `chromedriver`/`geckodriver --version` spawns.
//
// Hermetic: the available-apps cache is seeded with a sentinel app through
// patchAppCache (injected verify/detect), so "detection ran" is observable as
// the sentinel coming back, without probing any real browser.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sinon from "sinon";
import { spawnSync } from "node:child_process";
import { runNeedsAvailableApps, runSpecs } from "../dist/core/tests.js";
import {
  setConfig,
  patchAppCache,
  clearAppCache,
  getEnvironment,
} from "../dist/core/config.js";
import { detectAndResolveTests, runTests } from "../dist/core/index.js";

const spec = (contexts, testSteps) => [
  { specId: "s", tests: [{ testId: "t", ...(testSteps ? { steps: testSteps } : {}), contexts }] },
];

describe("runNeedsAvailableApps", function () {
  it("is false for shell, HTTP, code, wait, and variable steps only", function () {
    const steps = [
      { runShell: "echo hi" },
      { httpRequest: { url: "http://localhost" } },
      { runCode: { language: "javascript", code: "1" } },
      { wait: 10 },
      { loadVariables: ".env" },
      { checkLink: "http://localhost" },
    ];
    assert.equal(runNeedsAvailableApps(spec([{ platform: "linux", steps }])), false);
  });

  it("is false for no specs, no tests, and no contexts", function () {
    assert.equal(runNeedsAvailableApps([]), false);
    assert.equal(runNeedsAvailableApps(undefined), false);
    assert.equal(runNeedsAvailableApps([{ tests: [{ contexts: [] }] }]), false);
  });

  for (const key of ["goTo", "find", "click", "type", "screenshot", "record", "stopRecord", "runBrowserScript", "startSurface", "closeSurface", "swipe"]) {
    it(`is true for a context with a '${key}' step`, function () {
      const step = { [key]: key === "startSurface" ? { app: "x" } : "x" };
      assert.equal(runNeedsAvailableApps(spec([{ steps: [{ runShell: "a" }, step] }])), true);
    });
  }

  it("is true for a context that names a browser, even with shell-only steps", function () {
    assert.equal(
      runNeedsAvailableApps(spec([{ browser: { name: "chrome" }, steps: [{ runShell: "a" }] }])),
      true
    );
  });

  it("is true for a mobile-platform context", function () {
    for (const platform of ["android", "ios"]) {
      assert.equal(runNeedsAvailableApps(spec([{ platform, steps: [{ runShell: "a" }] }])), true);
    }
  });

  it("falls back to the test's steps when a context carries none", function () {
    assert.equal(runNeedsAvailableApps(spec([{}], [{ goTo: "http://x" }])), true);
    assert.equal(runNeedsAvailableApps(spec([{}], [{ runShell: "a" }])), false);
  });
});

describe("lazy available-apps detection", function () {
  this.timeout(60000);
  let cacheDir;
  const sentinel = { name: "chrome", version: "0-sentinel", path: "sentinel-chrome", driverPath: "sentinel-driver" };

  beforeEach(async function () {
    cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-apps-lazy-"));
    clearAppCache();
    await patchAppCache({ cacheDir }, [sentinel], {
      verify: async () => ({ ok: true }),
      detectDrivers: () => ({ chromium: true, gecko: true, safari: true }),
    });
  });
  afterEach(function () {
    sinon.restore();
    clearAppCache();
    fs.rmSync(cacheDir, { recursive: true, force: true });
  });

  const names = (apps) => apps.map((a) => a.version);

  it("setConfig still detects apps by default", async function () {
    const config = await setConfig({ config: { logLevel: "silent", input: ["./README.md"], cacheDir } });
    assert.deepEqual(names(config.environment.apps), ["0-sentinel"]);
  });

  it("setConfig with detectApps: false leaves environment.apps empty", async function () {
    const config = await setConfig({
      config: { logLevel: "silent", input: ["./README.md"], cacheDir },
      detectApps: false,
    });
    assert.deepEqual(config.environment.apps, []);
  });

  it("detectAndResolveTests (public API) still populates environment.apps", async function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-apps-lazy-spec-"));
    try {
      const input = path.join(dir, "shell.spec.json");
      fs.writeFileSync(input, JSON.stringify({ tests: [{ steps: [{ runShell: "echo hi" }] }] }));
      const resolved = await detectAndResolveTests({
        config: { logLevel: "silent", input: [input], cacheDir, telemetry: { send: false } },
      });
      assert.deepEqual(names(resolved.config.environment.apps), ["0-sentinel"]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function capturedLogs() {
    const lines = [];
    sinon.stub(console, "error").callsFake((...a) => lines.push(a.join(" ")));
    return lines;
  }
  const SKIP = /No context in this run uses a browser/;

  it("runSpecs skips detection for a shell-only run", async function () {
    const lines = capturedLogs();
    const platform = getEnvironment().platform;
    const report = await runSpecs({
      resolvedTests: {
        config: { logLevel: "debug", telemetry: { send: false }, environment: getEnvironment(), cacheDir },
        specs: spec([{ platform, steps: [{ runShell: "echo hi" }] }]),
      },
    });
    sinon.restore();
    assert.equal(report.summary.steps.pass, 1);
    assert.ok(lines.some((l) => SKIP.test(l)), "expected the skip debug line");
  });

  it("runSpecs still detects when a context names a browser", async function () {
    const lines = capturedLogs();
    // Another platform, so the context is skipped without launching anything;
    // detection still has to run because the context names a browser.
    const other = getEnvironment().platform === "linux" ? "windows" : "linux";
    const report = await runSpecs({
      resolvedTests: {
        config: { logLevel: "debug", telemetry: { send: false }, environment: getEnvironment(), cacheDir },
        specs: spec([{ platform: other, browser: { name: "chrome" }, steps: [{ runShell: "echo hi" }] }]),
      },
    });
    sinon.restore();
    assert.equal(report.summary.contexts.skipped, 1);
    assert.ok(!lines.some((l) => SKIP.test(l)), "detection was skipped for a browser context");
  });

  // An API key normally dispatches the run to the orchestration API, which
  // receives environment.apps. With DOC_DETECTIVE_API set the run is local
  // instead (the same willRunViaApi gate the dispatch uses), so a shell-only
  // run must still skip detection. The probe chdirs into the package root, so
  // a chdir spy observes whether it ran.
  it("an API key with DOC_DETECTIVE_API set (a local run) doesn't force detection", async function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-apps-lazy-api-"));
    const saved = process.env.DOC_DETECTIVE_API;
    process.env.DOC_DETECTIVE_API = "1";
    const freshCache = fs.mkdtempSync(path.join(os.tmpdir(), "dd-apps-lazy-cache-"));
    try {
      const input = path.join(dir, "shell.spec.json");
      fs.writeFileSync(input, JSON.stringify({ tests: [{ steps: [{ runShell: "echo hi" }] }] }));
      const chdir = sinon.spy(process, "chdir");
      const results = await runTests({
        input: [input],
        output: path.join(dir, "out"),
        logLevel: "silent",
        cacheDir: freshCache,
        telemetry: { send: false },
        integrations: { docDetectiveApi: { apiKey: "test-key" } },
      });
      const probed = chdir.getCalls().length;
      sinon.restore();
      assert.equal(results.summary.steps.pass, 1);
      assert.equal(probed, 0, "browser detection ran for a local shell-only run");
    } finally {
      if (saved === undefined) delete process.env.DOC_DETECTIVE_API;
      else process.env.DOC_DETECTIVE_API = saved;
      fs.rmSync(dir, { recursive: true, force: true });
      fs.rmSync(freshCache, { recursive: true, force: true });
    }
  });

  // The value can arrive through the config's loadVariables, which setConfig
  // reads, so the gate must read it after setConfig (ADR 01319).
  it("an API key with DOC_DETECTIVE_API from loadVariables (a local run) still runs locally", async function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-apps-lazy-loadvars-"));
    const names = ["DOC_DETECTIVE_API", "DOC_DETECTIVE_API_FILE", "DOC_DETECTIVE_API_URL"];
    const saved = names.map((name) => process.env[name]);
    names.forEach((name) => delete process.env[name]);
    process.env.DOC_DETECTIVE_API_URL = "http://127.0.0.1:1"; // nothing listens here
    try {
      const input = path.join(dir, "shell.spec.json");
      fs.writeFileSync(input, JSON.stringify({ tests: [{ steps: [{ runShell: "echo hi" }] }] }));
      const env = path.join(dir, ".env");
      fs.writeFileSync(env, "DOC_DETECTIVE_API=1\n");
      const results = await runTests({
        input: [input],
        output: path.join(dir, "out"),
        logLevel: "silent",
        loadVariables: env,
        telemetry: { send: false },
        integrations: { docDetectiveApi: { apiKey: "test-key" } },
      });
      assert.equal(results.summary.steps.pass, 1);
    } finally {
      names.forEach((name, k) => {
        if (saved[k] === undefined) delete process.env[name];
        else process.env[name] = saved[k];
      });
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  // The file form keeps a run local only when its plan was handed in (ADR 01319).
  // A stray file setting mustn't move an API-keyed run onto this machine.
  for (const handedIn of [true, false]) {
    it(`an API key with DOC_DETECTIVE_API_FILE set ${handedIn ? "runs a handed-in plan locally" : "still dispatches a run with no handed-in plan"}`, async function () {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-apps-lazy-apifile-"));
      const names = ["DOC_DETECTIVE_API", "DOC_DETECTIVE_API_FILE", "DOC_DETECTIVE_API_URL"];
      const saved = names.map((name) => process.env[name]);
      delete process.env.DOC_DETECTIVE_API;
      process.env.DOC_DETECTIVE_API_FILE = path.join(dir, "api.json");
      process.env.DOC_DETECTIVE_API_URL = "http://127.0.0.1:1"; // nothing listens here
      const steps = [{ runShell: "echo hi" }];
      try {
        const input = path.join(dir, "shell.spec.json");
        fs.writeFileSync(input, JSON.stringify({ tests: [{ steps }] }));
        const run = runTests(
          {
            input: [input],
            output: path.join(dir, "out"),
            logLevel: "silent",
            telemetry: { send: false },
            integrations: { docDetectiveApi: { apiKey: "test-key" } },
          },
          handedIn
            ? { resolvedTests: { resolvedTestsId: "r", config: {}, specs: [{ specId: "s", tests: [{ testId: "t", contexts: [{ contextId: "c", steps }] }] }] } }
            : {}
        );
        if (handedIn) assert.equal((await run).summary.steps.pass, 1);
        else await assert.rejects(run, /Couldn't run tests through the Doc Detective API/);
      } finally {
        names.forEach((name, k) => {
          if (saved[k] === undefined) delete process.env[name];
          else process.env[name] = saved[k];
        });
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });
  }

  // ADR 01275: an empty shard sends nothing to the API, so it has no use for
  // the environment.apps an API-dispatched run would otherwise carry.
  it("an empty shard of an API-dispatched run doesn't detect browsers", async function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-apps-lazy-shard-"));
    const saved = process.env.DOC_DETECTIVE_API;
    delete process.env.DOC_DETECTIVE_API;
    const freshCache = fs.mkdtempSync(path.join(os.tmpdir(), "dd-apps-lazy-cache-"));
    try {
      const input = path.join(dir, "shell.spec.json");
      fs.writeFileSync(input, JSON.stringify({ tests: [{ steps: [{ runShell: "echo hi" }] }] }));
      const chdir = sinon.spy(process, "chdir");
      const results = await runTests({
        input: [input],
        output: path.join(dir, "out"),
        logLevel: "silent",
        cacheDir: freshCache,
        telemetry: { send: false },
        shard: "2/2",
        integrations: { docDetectiveApi: { apiKey: "test-key" } },
      });
      const probed = chdir.getCalls().length;
      sinon.restore();
      const { specKeys, specDigests, runKey, configKey, ...counts } = results.shard;
      assert.deepEqual(counts, { index: 2, total: 2, specs: 0, runSpecs: 1 });
      assert.deepEqual(specKeys, []);
      assert.equal(probed, 0, "browser detection ran for an empty shard");
    } finally {
      if (saved !== undefined) process.env.DOC_DETECTIVE_API = saved;
      fs.rmSync(dir, { recursive: true, force: true });
      fs.rmSync(freshCache, { recursive: true, force: true });
    }
  });

  // An API key in the effective config dispatches the run to the API, and so
  // skips local detection and installs. A non-matching testFilter makes
  // runViaApi short-circuit offline, and the dispatch shows up as its debug line.
  const API_DISPATCH = /dispatched via Doc Detective Orchestration API/;

  it("an API key supplied only in a config file dispatches to the API (CLI)", function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-apps-lazy-filekey-"));
    try {
      const input = path.join(dir, "shell.spec.json");
      fs.writeFileSync(input, JSON.stringify({ tests: [{ steps: [{ runShell: "echo hi" }] }] }));
      const configFile = path.join(dir, "config.json");
      fs.writeFileSync(
        configFile,
        JSON.stringify({
          telemetry: { send: false },
          testFilter: ["definitely-not-a-real-test-id"],
          integrations: { docDetectiveApi: { apiKey: "file-only-key" } },
        })
      );
      const env = { ...process.env, CI: "1" };
      delete env.DOC_DETECTIVE_API;
      delete env.DOC_DETECTIVE;
      const res = spawnSync(
        process.execPath,
        [path.resolve("bin/doc-detective.js"), "--input", input, "--config", configFile, "--output", path.join(dir, "out"), "--logLevel", "debug"],
        { cwd: dir, encoding: "utf8", env }
      );
      assert.ok(API_DISPATCH.test(res.stdout + res.stderr), `not dispatched; exit ${res.status}`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("runTests runs a shell-only spec end to end without detection", async function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-apps-lazy-run-"));
    try {
      const input = path.join(dir, "shell.spec.json");
      fs.writeFileSync(input, JSON.stringify({ tests: [{ steps: [{ runShell: "echo hi" }] }] }));
      const lines = capturedLogs();
      const results = await runTests({
        input: [input],
        output: path.join(dir, "out"),
        logLevel: "debug",
        cacheDir,
        telemetry: { send: false },
      });
      sinon.restore();
      assert.equal(results.summary.steps.pass, 1);
      assert.ok(lines.some((l) => SKIP.test(l)), "expected the skip debug line");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
