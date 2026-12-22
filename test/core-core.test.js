const originalConsoleError = console.error;
import fs from "node:fs";
import { runTests } from "../dist/core/index.js";
import { loadHeavyDep } from "../dist/runtime/loader.js";
import assert from "node:assert/strict";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { freezeAllowanceMs } from "./freeze-allowance.js";

const artifactPath = path.resolve("./test/core-artifacts");
const config_base = JSON.parse(fs.readFileSync(`${artifactPath}/config.json`, "utf8"));
// Screenshots and recordings are on by default (ADR 01177); tests that aren't
// about them turn them off.
const NO_AUTO_CAPTURE = { autoScreenshot: false, autoRecord: false };

describe("Run tests successfully", function () {
  // 30 minutes for the combined core test suite (runs all specs in one Appium session)
  this.timeout(1800000);
  describe("Core test suite", function () {
    // Minimal smoke. The bulk of the fixtures now run OUTSIDE mocha, in the
    // per-feature Doc Detective GitHub Action jobs (one group dir under
    // test/core-artifacts/<group> per job, fanned across all 3 OSes) — see
    // .github/workflows/fixtures.yml and adrs/01022-*. This pass only exercises
    // the broad "Do all the things!" spec (test.spec.json: checkLink +
    // httpRequest + goTo + find/type + recording in one test), so a gross
    // breakage in the combined runTests() pipeline still fails fast under mocha.
    // Deep per-feature coverage lives in the group jobs; the recording/display-
    // mutex concurrency behavior is covered by the recording group job and
    // test/concurrency.test.js. concurrentRunners is set here (not in
    // config.json) so the shared config_base stays serial for other consumers
    // like appium-port-conflict.test.js, which probes single-Appium port behavior.
    it("Smoke: the 'do all the things' spec passes end-to-end", async () => {
      const config_tests = JSON.parse(JSON.stringify(config_base));
      config_tests.input = path.resolve(artifactPath, "test.spec.json");
      config_tests.concurrentRunners = 2;
      const result = await runTests(config_tests);
      if (result === null) assert.fail("Expected result to be non-null");
      // A single-spec run must not collapse to whole-run serial.
      assert.notEqual(
        result.recordingForcedSerial,
        true,
        "Run was forced whole-run serial; recordings should serialize on the display mutex instead, leaving the rest parallel."
      );
      const failedSpecs = result.specs.filter((s) => s.result === "FAIL");
      assert.equal(
        result.summary.specs.fail,
        0,
        `${failedSpecs.length} spec(s) failed: ${failedSpecs.map((s) => s.specId).join(", ")}`
      );
      // The inline warm phase ran before Phase 2 and reported its tasks: a
      // browser run at concurrentRunners 2 always plans the browser install
      // (skipped when already available) and the session probe. Enum
      // membership (kind/outcome values) is the report_v3 schema's contract,
      // policed by src/common/test/validate.test.js — this smoke asserts the
      // shape and the browser tasks only.
      assert.ok(result.warm, "report.warm missing");
      assert.equal(typeof result.warm.durationMs, "number");
      assert.ok(Array.isArray(result.warm.tasks));
      for (const task of result.warm.tasks) {
        assert.equal(typeof task.name, "string");
        assert.equal(typeof task.kind, "string");
        assert.equal(typeof task.outcome, "string");
        assert.equal(typeof task.durationMs, "number");
      }
      assert.ok(
        result.warm.tasks.some(
          (t) => t.kind === "browser-install" || t.kind === "session-probe"
        ),
        `expected browser warm tasks, got: ${JSON.stringify(result.warm.tasks)}`
      );
    });
  });

  it("A run with no provisioning needs reports an empty warm phase", async () => {
    // Shell-only spec: the warm planner derives nothing, so the phase is a
    // no-op by construction — baseline latency unchanged. Hermetic on every OS.
    const shellOnly = {
      tests: [{ testId: "warm-noop", steps: [{ runShell: "echo warm" }] }],
    };
    fs.mkdirSync(path.resolve("./.tmp"), { recursive: true });
    const tempFilePath = path.resolve("./.tmp/temp-warm-noop-test.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(shellOnly, null, 2));
    try {
      const result = await runTests({ input: tempFilePath });
      assert.equal(result.summary.specs.fail, 0);
      assert.deepEqual(result.warm, { durationMs: 0, tasks: [] });
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("A `matrix` runs one context per value, each reporting its ID and values (ADR 01240)", async () => {
    const spec = {
      tests: [
        {
          testId: "matrix-ran",
          runOn: [{ matrix: { word: ["alpha", "beta"] } }],
          steps: [{ runShell: { command: "echo $$matrix.word", stdio: "$$matrix.word" } }],
        },
        {
          testId: "matrix-skipped",
          runOn: [{ requires: "doc-detective-no-such-binary-xyz", matrix: { n: [1, 2] } }],
          steps: [{ runShell: "echo $$matrix.n" }],
        },
      ],
    };
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "matrix-report-"));
    const tempFilePath = path.join(tempDir, "matrix.spec.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(spec, null, 2));
    try {
      const result = await runTests({ input: tempFilePath, logLevel: "error" });
      const [ran, skipped] = result.specs[0].tests;
      assert.deepEqual(ran.contexts.map((c) => c.contextId), ["default~word=alpha", "default~word=beta"]);
      assert.deepEqual(ran.contexts.map((c) => c.matrix), [{ word: "alpha" }, { word: "beta" }]);
      assert.deepEqual(ran.contexts.map((c) => c.result), ["PASS", "PASS"]);
      assert.deepEqual(skipped.contexts.map((c) => [c.result, c.matrix]), [["SKIPPED", { n: 1 }], ["SKIPPED", { n: 2 }]]);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("An include's `if` and `unsafe` skip each included step, for its reason (ADR 01267)", async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "include-guards-"));
    const write = (name, tests) => fs.writeFileSync(path.join(tempDir, name), JSON.stringify({ tests }, null, 2));
    // Each included step fails if it runs, so only a skip passes it.
    write("shared.json", [{ testId: "shared", steps: [{ runShell: "exit 1" }, { runShell: "exit 1" }] }]);
    write("main.spec.json", [
      { testId: "if-false", steps: [{ includeSteps: "shared.json", if: "$$platform == nonexistentos" }] },
      { testId: "unsafe", steps: [{ includeSteps: "shared.json", unsafe: true }] },
    ]);
    try {
      const result = await runTests({ input: path.join(tempDir, "main.spec.json"), logLevel: "error" });
      const steps = (testId) => result.specs[0].tests.find((t) => t.testId === testId).contexts[0].steps;
      for (const [testId, reason] of [
        ["if-false", "Skipped: guard `if` condition not met."],
        ["unsafe", "Skipped: unsafe steps aren't allowed. Pass `--allow-unsafe` to run them."],
      ]) {
        assert.deepEqual(
          steps(testId).map((s) => [s.runShell.command, s.result, s.resultDescription]),
          [["exit 1", "SKIPPED", reason], ["exit 1", "SKIPPED", reason]],
          testId
        );
      }
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("An included repeated step ID reads its latest run, as the steps as written do (ADR 01267)", async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "include-repeated-"));
    const write = (name, tests) => fs.writeFileSync(path.join(tempDir, name), JSON.stringify({ tests }, null, 2));
    // The caller has `a` too, so both included `a` steps are renamed.
    write("shared.json", [{ steps: [
      { stepId: "a", runShell: "echo first" },
      { stepId: "a", runShell: { command: "exit 2", exitCodes: [2] } },
      { if: "$$steps.a.outputs.exitCode == 2", runShell: "echo latest" },
      { if: "$$steps.a.outputs.exitCode == 0", runShell: "exit 1" },
    ] }]);
    write("main.spec.json", [{ steps: [{ stepId: "a", runShell: "echo own" }, { includeSteps: "shared.json" }] }]);
    try {
      const result = await runTests({ input: path.join(tempDir, "main.spec.json"), logLevel: "error" });
      const steps = result.specs[0].tests[0].contexts[0].steps;
      assert.deepEqual(steps.slice(0, 3).map((s) => s.stepId), ["a", "a-2", "a-2"]);
      assert.deepEqual(steps.map((s) => s.result), ["PASS", "PASS", "PASS", "PASS", "SKIPPED"]);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("A `matrix` mistake rejects the run before anything runs (ADR 01240)", async () => {
    const spec = {
      tests: [{ testId: "t", runOn: [{ matrix: { theme: ["a", "b"] } }], steps: [{ runShell: "echo hi" }] }],
    };
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "matrix-invalid-"));
    const tempFilePath = path.join(tempDir, "matrix.spec.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(spec, null, 2));
    try {
      await assert.rejects(runTests({ input: tempFilePath, logLevel: "error" }), (error) => {
        assert.match(error.message, /^Invalid test specifications, so nothing ran:/);
        assert.match(error.message, /tests\[0\]: `matrix` key `theme` isn't used\. Reference it as `\$\$matrix\.theme` or remove it\./);
        return true;
      });
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("Page emulation a browser can't do SKIPs the context before any browser starts (ADR 01223)", async () => {
    const platform = { win32: "windows", darwin: "mac" }[process.platform] ?? "linux";
    const spec = {
      tests: [
        {
          testId: "firefox-clock",
          runOn: [
            {
              platforms: platform,
              browsers: { name: "firefox", clock: "2026-12-03T09:00:00Z" },
            },
          ],
          steps: [{ goTo: "http://localhost:8092" }],
        },
      ],
    };
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "emulation-skip-"));
    const tempFilePath = path.join(tempDir, "emulation-skip.spec.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(spec, null, 2));
    try {
      const result = await runTests({ input: tempFilePath, logLevel: "error" });
      const contexts = result.specs[0].tests[0].contexts;
      assert.equal(contexts.length, 1);
      assert.equal(contexts[0].result, "SKIPPED");
      assert.equal(
        contexts[0].resultDescription,
        "Skipped: `firefox` can't set `clock`."
      );
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("An unmet context `requires` gate SKIPs the context with the unmet-requirements reason (and a met gate runs)", async () => {
    // Two tests: one gated on a command that cannot exist (context must land
    // SKIPPED with a reason naming the missing command — never FAIL), and one
    // gated on `node` (must actually run and PASS, proving the gate doesn't
    // over-skip). Non-driver steps only, so this is hermetic on every OS.
    const requiresTest = {
      tests: [
        {
          testId: "gate-unmet",
          runOn: [{ requires: "doc-detective-no-such-binary-xyz" }],
          steps: [{ runShell: "echo should-never-run" }],
        },
        {
          testId: "gate-met",
          runOn: [{ requires: "node" }],
          steps: [{ runShell: "echo ran" }],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-requires-test.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(requiresTest, null, 2));
    const config = { input: tempFilePath, logLevel: "debug" };
    try {
      const result = await runTests(config);
      const tests = result.specs[0].tests;
      const unmet = tests.find((t) => t.testId === "gate-unmet");
      const met = tests.find((t) => t.testId === "gate-met");

      // Guard first so an empty contexts array can't render the per-context
      // assertions vacuously true.
      assert.ok(unmet.contexts.length > 0, "gate-unmet resolved no contexts");
      for (const ctx of unmet.contexts) {
        assert.equal(ctx.result, "SKIPPED");
        assert.match(ctx.resultDescription, /^Skipped: unmet requirements: /);
        assert.match(ctx.resultDescription, /doc-detective-no-such-binary-xyz/);
      }
      assert.equal(unmet.result, "SKIPPED");

      assert.equal(met.result, "PASS");
      assert.equal(result.summary.specs.fail, 0);
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  describe("durationMs on report nodes", function () {
    // Timing is a report *output*, so it can't be asserted through the
    // fixture gate (a spec can't read its own report). These run the real
    // pipeline over hermetic shell-only specs and assert the emitted shape.
    // See adrs/01083-record-durationms-on-report-nodes.md.
    this.timeout(300000);

    async function runSpecObject(spec, name, configOverrides = {}) {
      fs.mkdirSync(path.resolve("./.tmp"), { recursive: true });
      const tempFilePath = path.resolve(`./.tmp/temp-${name}.json`);
      fs.writeFileSync(tempFilePath, JSON.stringify(spec, null, 2));
      try {
        return await runTests({ input: tempFilePath, ...configOverrides });
      } finally {
        fs.unlinkSync(tempFilePath);
      }
    }

    const isDuration = (value, label) => {
      assert.equal(typeof value, "number", `${label} durationMs is not a number`);
      assert.ok(
        Number.isInteger(value),
        `${label} durationMs ${value} is not an integer`
      );
      assert.ok(value >= 0, `${label} durationMs ${value} is negative`);
    };

    it("records durationMs on every node of a completed run, and rolls up", async () => {
      const spec = {
        tests: [
          {
            testId: "dur-a",
            steps: [{ runShell: "echo a1" }, { runShell: "echo a2" }],
          },
          { testId: "dur-b", steps: [{ runShell: "echo b1" }] },
        ],
      };
      const result = await runSpecObject(spec, "durations-rollup");

      isDuration(result.durationMs, "run");
      assert.ok(result.specs.length > 0, "run produced no specs");
      for (const specReport of result.specs) {
        isDuration(specReport.durationMs, "spec");
        assert.ok(specReport.tests.length > 0, "spec produced no tests");
        let testSum = 0;
        for (const testReport of specReport.tests) {
          isDuration(testReport.durationMs, "test");
          assert.ok(
            testReport.contexts.length > 0,
            "test resolved no contexts"
          );
          let contextSum = 0;
          for (const contextReport of testReport.contexts) {
            isDuration(contextReport.durationMs, "context");
            assert.ok(contextReport.steps.length > 0, "context ran no steps");
            let stepSum = 0;
            for (const stepReport of contextReport.steps) {
              isDuration(stepReport.durationMs, "step");
              stepSum += stepReport.durationMs;
            }
            // Steps are serial within a context, and the context clock also
            // covers preflight and teardown, so this is a true lower bound.
            assert.ok(
              contextReport.durationMs >= stepSum,
              `context ${contextReport.durationMs}ms < sum of steps ${stepSum}ms`
            );
            contextSum += contextReport.durationMs;
          }
          assert.equal(
            testReport.durationMs,
            contextSum,
            "test durationMs is not the sum of its contexts"
          );
          testSum += testReport.durationMs;
        }
        assert.equal(
          specReport.durationMs,
          testSum,
          "spec durationMs is not the sum of its tests"
        );
      }
    });

    it("reports the final attempt's time for a step re-run by onFail retry", async () => {
      // Always fails, so it burns all 3 attempts with a 400ms wait between
      // them. The step itself is near-instant, so a final-attempt duration is
      // far below the ~800ms of accumulated backoff a summed duration would
      // have to exceed.
      const spec = {
        tests: [
          {
            testId: "dur-retry",
            steps: [
              {
                runShell: "node -e \"process.exit(1)\"",
                onFail: [{ retry: { limit: 2, delay: 400 } }, { continue: true }],
              },
            ],
          },
        ],
      };
      const result = await runSpecObject(spec, "durations-retry");
      const context = result.specs[0].tests[0].contexts[0];
      const step = context.steps[0];

      assert.equal(step.attempts, 3, "expected the step to run 3 times");
      isDuration(step.durationMs, "retried step");
      assert.ok(
        step.durationMs < 800,
        `step durationMs ${step.durationMs}ms looks like a sum across attempts, not the final attempt`
      );
      // The context clock DOES span every attempt plus the backoff waits.
      assert.ok(
        context.durationMs >= 800,
        `context durationMs ${context.durationMs}ms should span both 400ms backoff waits`
      );
    });

    it("records durationMs on steps that never executed", async () => {
      // The second step is unreachable: the first fails and stops the test, so
      // step 2 lands SKIPPED without ever running. It still carries the field.
      const spec = {
        tests: [
          {
            testId: "dur-skipped",
            steps: [
              { runShell: "node -e \"process.exit(1)\"" },
              { runShell: "echo unreachable" },
            ],
          },
        ],
      };
      const result = await runSpecObject(spec, "durations-skipped");
      const steps = result.specs[0].tests[0].contexts[0].steps;
      assert.equal(steps.length, 2, "expected both steps to be reported");
      assert.equal(steps[1].result, "SKIPPED");
      assert.equal(steps[1].durationMs, 0);
    });

    it("records durationMs on contexts that were skipped before running", async () => {
      // A false test guard makes prepareContextSlot synthesize a SKIPPED
      // context report that never reaches the runner's clock — one of several
      // such sites. The Phase 3 pass is what guarantees it still carries the
      // field, so a reporter never sees `undefined`.
      const spec = {
        tests: [
          {
            testId: "dur-guard-skip",
            if: "$$env.DOC_DETECTIVE_NO_SUCH_VAR === 'never'",
            steps: [{ runShell: "echo should-not-run" }],
          },
          { testId: "dur-guard-run", steps: [{ runShell: "echo ran" }] },
        ],
      };
      const result = await runSpecObject(spec, "durations-guard-skip");
      const tests = result.specs[0].tests;
      const skipped = tests.find((t) => t.testId === "dur-guard-skip");
      assert.ok(skipped.contexts.length > 0, "guard-skipped test had no contexts");
      for (const context of skipped.contexts) {
        assert.equal(context.result, "SKIPPED");
        isDuration(context.durationMs, "guard-skipped context");
      }
      isDuration(skipped.durationMs, "guard-skipped test");
    });

    it("does not throw on a run where filters match no specs", async () => {
      const spec = {
        tests: [{ testId: "dur-filtered", steps: [{ runShell: "echo hi" }] }],
      };
      const result = await runSpecObject(spec, "durations-zero-spec", {
        testFilter: ["no-such-test-matches-this"],
      });
      assert.deepEqual(result.specs, []);
      isDuration(result.durationMs, "zero-spec run");
    });
  });

  describe("runShell shell selection", function () {
    // Shell steps run through real spawns; give slow Windows JIT paths room.
    this.timeout(300000);

    async function runShellSpec(steps, configOverrides = {}) {
      const spec = { tests: [{ testId: "shell-test", steps }] };
      // Scratch specs live under the gitignored .tmp/ (see CLAUDE.md
      // "Testing behavior") so a killed run can't orphan them into a commit.
      fs.mkdirSync(path.resolve("./.tmp"), { recursive: true });
      const tempFilePath = path.resolve(
        `./.tmp/temp-shell-test-${Date.now()}-${Math.random().toString(36).slice(2)}.json`
      );
      fs.writeFileSync(tempFilePath, JSON.stringify(spec, null, 2));
      try {
        return await runTests({ input: tempFilePath, ...configOverrides });
      } finally {
        fs.unlinkSync(tempFilePath);
      }
    }

    it("defaults to bash on every platform (bash-only syntax passes)", async function () {
      // `[[ ]]` is a bashism: it errors under cmd.exe AND under dash (the
      // /bin/sh of Debian/Ubuntu), so this passing proves the default shell
      // is genuinely bash — not the old platform default.
      const result = await runShellSpec([
        {
          runShell: {
            command: '[[ "ok" == o* ]] && echo bash-default-works',
            stdio: "bash-default-works",
          },
        },
      ]);
      assert.equal(result.summary.specs.fail, 0, JSON.stringify(result.specs, null, 2));
      assert.equal(result.summary.specs.pass, 1);
    });

    it("honors a config-level shell default and a step-level override (Windows)", async function () {
      if (process.platform !== "win32") this.skip();
      const result = await runShellSpec(
        [
          {
            // Inherits config.shell = cmd: %VAR% expansion only happens in cmd.
            runShell: {
              command: "echo %PROCESSOR_ARCHITECTURE%",
              stdio: "/^(?!.*%PROCESSOR_ARCHITECTURE%).+/",
            },
          },
          {
            // Step-level bash wins over the config-level cmd.
            runShell: {
              command: '[[ "ok" == o* ]] && echo step-override-works',
              shell: "bash",
              stdio: "step-override-works",
            },
          },
        ],
        { shell: "cmd" }
      );
      assert.equal(result.summary.specs.fail, 0, JSON.stringify(result.specs, null, 2));
      assert.equal(result.summary.specs.pass, 1);
    });

    it("FAILs cmd and powershell steps off Windows with an actionable message", async function () {
      if (process.platform === "win32") this.skip();
      for (const shell of ["cmd", "powershell"]) {
        const result = await runShellSpec([
          { runShell: { command: "echo hi", shell } },
        ]);
        assert.equal(result.summary.specs.fail, 1);
        const step = result.specs[0].tests[0].contexts[0].steps[0];
        assert.equal(step.result, "FAIL");
        assert.match(step.resultDescription, /only supported on Windows/);
      }
    });

    it("runs the powershell shell on Windows", async function () {
      if (process.platform !== "win32") this.skip();
      const result = await runShellSpec([
        {
          runShell: {
            command: "echo $PSEdition",
            shell: "powershell",
            stdio: "Desktop",
          },
        },
      ]);
      assert.equal(result.summary.specs.fail, 0, JSON.stringify(result.specs, null, 2));
    });

    it("runCode pins its interpreter shell — a powershell config default can't break it (Windows)", async function () {
      // Regression: runCode's quoted interpreter path is NOT a valid command
      // under `powershell -c` (a leading quoted string is a string
      // expression there), so runCode must pin the shell for the generated
      // runShell step instead of inheriting the config default.
      if (process.platform !== "win32") this.skip();
      const result = await runShellSpec(
        [
          {
            runCode: {
              language: "bash",
              code: "echo pinned-shell-ok",
              stdio: "pinned-shell-ok",
            },
          },
          {
            runCode: {
              language: "javascript",
              code: "console.log('js-pinned-ok')",
              stdio: "js-pinned-ok",
            },
          },
        ],
        { shell: "powershell" }
      );
      assert.equal(result.summary.specs.fail, 0, JSON.stringify(result.specs, null, 2));
      assert.equal(result.summary.specs.pass, 1);
    });

    it("runCode language bash works on every platform, including Windows", async function () {
      // The historical "runCode doesn't support bash on Windows" guard is
      // lifted: the interpreter resolves the same lazily-installed Git Bash.
      const result = await runShellSpec([
        {
          runCode: {
            language: "bash",
            code: 'echo "hello-from-bash-$((21 * 2))"',
            stdio: "hello-from-bash-42",
          },
        },
      ]);
      assert.equal(result.summary.specs.fail, 0, JSON.stringify(result.specs, null, 2));
      assert.equal(result.summary.specs.pass, 1);
    });
  });

  it("An app-driver test on an unsupported host SKIPs via the app preflight with gating guidance", async function () {
    // Covers runContext's app-surface preflight block (native app phases
    // A1/A2). Windows and macOS hosts would attempt a REAL driver install
    // here, and launching native sessions inside the mocha process is
    // exactly the interaction #501 tracks — so this asserts the SKIP leg on
    // the platforms where the preflight gates (Linux, until phase A8), and
    // the fixture matrix's apps group covers the Windows/macOS launches
    // out-of-process.
    if (process.platform === "win32" || process.platform === "darwin")
      this.skip();
    const appTest = {
      tests: [
        {
          testId: "app-preflight",
          steps: [{ startSurface: { app: "/usr/bin/never-launched" } }],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-app-preflight-test.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(appTest, null, 2));
    try {
      const result = await runTests({ input: tempFilePath, logLevel: "debug" });
      const test = result.specs[0].tests[0];
      assert.ok(test.contexts.length > 0, "no contexts resolved");
      for (const ctx of test.contexts) {
        assert.equal(ctx.result, "SKIPPED");
        assert.equal(
          ctx.resultDescription,
          "Skipped: native app surfaces don't run on `linux`. They run on Windows, macOS, Android, and iOS. Gate the test with `runOn` platforms so this skip is intentional."
        );
      }
      assert.equal(result.summary.specs.fail, 0);
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("An android context with an unsupported browser SKIPs via the A5 support matrix", async function () {
    // Covers runContext's mobile-platform branch. A *native* android context —
    // and, as of phase A5, a chrome mobile-web context — can legitimately PASS
    // on a capable host (and could lazily install the toolchain), so this test
    // deliberately requests firefox: the mobile-browser support matrix SKIPs it
    // *before* any SDK detection/install/boot — a deterministic, hermetic
    // outcome on every host. NO_ANDROID_AUTOINSTALL is belt-and-suspenders
    // against any toolchain download. (The gate permutations are covered
    // hermetically in test/mobile-browser.test.js.)
    const prevNoInstall = process.env.DOC_DETECTIVE_NO_ANDROID_AUTOINSTALL;
    process.env.DOC_DETECTIVE_NO_ANDROID_AUTOINSTALL = "1";
    const androidTest = {
      tests: [
        {
          testId: "android-gate",
          runOn: [{ platforms: "android", browsers: "firefox" }],
          steps: [{ goTo: "https://example.com" }],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-android-gate-test.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(androidTest, null, 2));
    try {
      const result = await runTests({ input: tempFilePath, logLevel: "debug" });
      const test = result.specs[0].tests[0];
      assert.ok(test.contexts.length > 0, "no contexts resolved");
      for (const ctx of test.contexts) {
        assert.equal(ctx.result, "SKIPPED");
        assert.match(ctx.resultDescription, /^Skipped: `firefox` isn't available on `android`\./);
        assert.match(ctx.resultDescription, /chrome/);
      }
      assert.equal(result.summary.specs.fail, 0);
    } finally {
      if (prevNoInstall === undefined)
        delete process.env.DOC_DETECTIVE_NO_ANDROID_AUTOINSTALL;
      else process.env.DOC_DETECTIVE_NO_ANDROID_AUTOINSTALL = prevNoInstall;
      fs.unlinkSync(tempFilePath);
    }
  });

  it("An ios context with an unsupported browser SKIPs via the A5 support matrix", async function () {
    // chrome-on-ios lands on the matrix skip before the toolchain probe, so
    // this is hermetic on every host — including macOS, where safari-on-ios
    // would instead proceed to a real simulator (covered by the mobile-web-ios
    // fixtures).
    const iosTest = {
      tests: [
        {
          testId: "ios-matrix-gate",
          runOn: [{ platforms: "ios", browsers: "chrome" }],
          steps: [{ goTo: "https://example.com" }],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-ios-matrix-gate-test.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(iosTest, null, 2));
    try {
      const result = await runTests({ input: tempFilePath, logLevel: "debug" });
      const test = result.specs[0].tests[0];
      assert.ok(test.contexts.length > 0, "no contexts resolved");
      for (const ctx of test.contexts) {
        assert.equal(ctx.result, "SKIPPED");
        assert.match(ctx.resultDescription, /^Skipped: `chrome` isn't available on `ios`\./);
        assert.match(ctx.resultDescription, /safari/);
      }
      assert.equal(result.summary.specs.fail, 0);
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("A mobile context with device-fixed browser config FAILs with a device pointer", async function () {
    // headless:false contradicts the device-owned display, so it's a loud FAIL
    // (an authored contradiction), not a SKIP. Hermetic: the config gate runs
    // before any toolchain work on every host.
    const badConfigTest = {
      tests: [
        {
          testId: "android-config-gate",
          runOn: [
            {
              platforms: "android",
              browsers: { name: "chrome", headless: false },
            },
          ],
          steps: [{ goTo: "https://example.com" }],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-android-config-test.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(badConfigTest, null, 2));
    try {
      const result = await runTests({ input: tempFilePath, logLevel: "debug" });
      const test = result.specs[0].tests[0];
      assert.ok(test.contexts.length > 0, "no contexts resolved");
      for (const ctx of test.contexts) {
        assert.equal(ctx.result, "FAIL");
        assert.match(ctx.resultDescription, /device\.headless/);
      }
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("A mixed native-app + web mobile context SKIPs with a split-the-test pointer", async function () {
    // Interleaving app surfaces and the device browser in ONE mobile context is
    // deferred (NATIVE_APP/WEBVIEW switching lands with the A6 vocabulary
    // work); the gate skips deterministically before any device work.
    const mixedTest = {
      tests: [
        {
          testId: "android-mixed-gate",
          runOn: [{ platforms: "android", browsers: "chrome" }],
          steps: [
            { startSurface: { app: "com.example.app" } },
            { goTo: "https://example.com" },
          ],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-android-mixed-test.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(mixedTest, null, 2));
    try {
      const result = await runTests({ input: tempFilePath, logLevel: "debug" });
      const test = result.specs[0].tests[0];
      assert.ok(test.contexts.length > 0, "no contexts resolved");
      for (const ctx of test.contexts) {
        assert.equal(ctx.result, "SKIPPED");
        assert.match(ctx.resultDescription, /separate/i);
      }
      assert.equal(result.summary.specs.fail, 0);
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("An ios target context SKIPs on a non-mac host with toolchain guidance", async function () {
    // Host != target for mobile, so an ios context resolves on any host. On a
    // NON-mac host the toolchain probe fails and the context SKIPs with macOS
    // guidance (asserted here). On a macOS host iOS actually executes against a
    // managed simulator (phase A4) — a real PASS/SKIP that needs a booted
    // simulator, so it's covered by the apps-ios fixtures, not this unit leg.
    if (process.platform === "darwin") this.skip();
    const iosTest = {
      tests: [
        {
          testId: "ios-gate",
          runOn: [{ platforms: "ios" }],
          steps: [{ startSurface: { app: "com.apple.Preferences" } }],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-ios-gate-test.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(iosTest, null, 2));
    try {
      const result = await runTests({ input: tempFilePath, logLevel: "debug" });
      const test = result.specs[0].tests[0];
      assert.ok(test.contexts.length > 0, "no contexts resolved");
      for (const ctx of test.contexts) {
        assert.equal(ctx.result, "SKIPPED");
        assert.match(ctx.resultDescription, /iOS/);
        assert.match(ctx.resultDescription, /macOS|Xcode|simctl/);
      }
      assert.equal(result.summary.specs.fail, 0);
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("DOC_DETECTIVE_NO_IOS_AUTOINSTALL never skips an ios context or warns on its own (ADR 01214)", async function () {
    // The Android variable SKIPs the context and names itself in the reason.
    // The iOS one only turns off the first-use WebDriverAgent build, so the
    // context resolves exactly as it would without it. On a non-mac host that
    // is the toolchain SKIP, with no warning. On macOS the context opens a
    // real simulator session, which the mobile-web-ios fixture leg covers.
    // The build decisions themselves are unit-tested in ios-installer.test.js.
    if (process.platform === "darwin") this.skip();
    const prevNoInstall = process.env.DOC_DETECTIVE_NO_IOS_AUTOINSTALL;
    const iosTest = {
      tests: [
        {
          testId: "ios-no-autoinstall",
          runOn: [{ platforms: "ios" }],
          steps: [{ startSurface: { app: "com.apple.Preferences" } }],
        },
        {
          testId: "ios-web-no-autoinstall",
          runOn: [{ platforms: "ios", browsers: "safari" }],
          steps: [{ goTo: "https://example.com" }],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-ios-no-autoinstall-test.json");
    try {
      // Inside the try, so a failed write can't leave the variable set.
      process.env.DOC_DETECTIVE_NO_IOS_AUTOINSTALL = "1";
      fs.writeFileSync(tempFilePath, JSON.stringify(iosTest, null, 2));
      const result = await runTests({ input: tempFilePath, logLevel: "debug" });
      const contexts = result.specs[0].tests.flatMap((test) => test.contexts);
      assert.equal(contexts.length, 2, "one context per test");
      for (const ctx of contexts) {
        assert.equal(ctx.result, "SKIPPED");
        assert.match(ctx.resultDescription, /macOS|Xcode|simctl/);
        assert.doesNotMatch(ctx.resultDescription, /DOC_DETECTIVE_NO_IOS_AUTOINSTALL/);
        assert.equal(ctx.warnings, undefined);
      }
      assert.equal(result.summary.specs.fail, 0);
    } finally {
      if (prevNoInstall === undefined)
        delete process.env.DOC_DETECTIVE_NO_IOS_AUTOINSTALL;
      else process.env.DOC_DETECTIVE_NO_IOS_AUTOINSTALL = prevNoInstall;
      fs.rmSync(tempFilePath, { force: true });
    }
  });

  it("Shorthand find returns without waiting out the timeout on a hit, and FAILs after the full timeout on a miss (ADR 01130)", async () => {
    // The not-found permutation of interactions/find-shorthand.spec.json: it
    // FAILs by design, so the PASS/SKIPPED fixture gate can't carry it.
    const spec = {
      tests: [
        {
          steps: [
            { goTo: "http://localhost:8092/find-shorthand.html" },
            { find: "Shorthand text target" },
            { find: "No such shorthand target" },
          ],
        },
      ],
    };
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "find-shorthand-"));
    const tempFilePath = path.join(tempDir, "find-shorthand.spec.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(spec, null, 2));
    try {
      const result = await runTests({ input: tempFilePath, logLevel: "debug", ...NO_AUTO_CAPTURE });
      const context = result.specs[0].tests[0].contexts.find(
        (c) => c.steps && c.steps.length
      );
      assert.ok(context, "expected a context that ran steps");
      const [, hit, miss] = context.steps;
      assert.equal(hit.result, "PASS");
      // Pre-ADR 01130 every shorthand hit took the full 5s default timeout.
      assert.ok(
        hit.durationMs < 4000,
        `shorthand hit took ${hit.durationMs}ms; it must not wait out the timeout`
      );
      assert.equal(miss.result, "FAIL");
      assert.equal(miss.outputs.found, false);
      assert.equal(miss.resultDescription, "Couldn't find element `No such shorthand target`.");
      // Nothing on the page is close, so it's an assertion failure (ADR 01194).
      assert.deepEqual(miss.outputs.nearMatches, []);
      assert.equal(miss.resultCode, "assertion");
      assert.equal(miss.resultHint, undefined);
      assert.equal(hit.resultCode, undefined);
      assert.ok(
        miss.durationMs >= 5000,
        `shorthand miss returned after ${miss.durationMs}ms; it must poll the full 5s timeout`
      );
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("saveState's string form won't replace a file, and loadState before goTo FAILs (sessions/state.spec.json's expected FAILs)", async () => {
    // These FAIL by design, so the PASS/SKIPPED fixture gate can't carry them.
    // A fresh outputDir lets the string-form save run first and then hit its
    // own file.
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "state-fails-"));
    const spec = {
      tests: [
        {
          steps: [
            { goTo: "http://localhost:8092/cookies/set/dd_state_fail/1" },
            { saveState: "auth.json" },
            { saveState: "auth.json" },
          ],
        },
        { steps: [{ loadState: "seeded.json" }] },
      ],
    };
    fs.writeFileSync(
      path.join(tempDir, "seeded.json"),
      JSON.stringify({ cookies: [{ name: "sid", value: "1", domain: "localhost", path: "/" }], origins: [] })
    );
    const tempFilePath = path.join(tempDir, "state-fails.spec.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(spec, null, 2));
    try {
      const result = await runTests({ input: tempFilePath, outputDir: tempDir, logLevel: "debug", ...NO_AUTO_CAPTURE });
      const ran = (test) => test.contexts.find((c) => c.steps && c.steps.length);
      const file = path.join(tempDir, "auth.json");

      const [, saved, again] = ran(result.specs[0].tests[0]).steps;
      assert.equal(saved.result, "PASS", saved.resultDescription);
      assert.equal(saved.outputs.path, file);
      assert.equal(again.result, "FAIL");
      assert.equal(again.resultDescription, `Couldn't save state: \`${file}\` exists. Set \`overwrite\` to \`true\` to replace it.`);

      const [load] = ran(result.specs[0].tests[1]).steps;
      assert.equal(load.result, "FAIL");
      assert.equal(load.resultDescription, "Couldn't load state: no site is open. Use `goTo` first.");
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("A cropped screenshot shows the element, not a fixed header that overlaps it (#145)", async () => {
    // The page's red fixed header covers the top of the viewport. Scrolling the
    // crop target to the top edge put it under the header, so the crop showed
    // the banner instead of the blue button.
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "crop-sticky-"));
    const crop = (text, file) => ({
      screenshot: { path: file, directory: tempDir, crop: { elementText: text, padding: 5 } },
    });
    const spec = {
      tests: [
        {
          steps: [
            { goTo: "http://localhost:8092/crop-sticky-header.html" },
            crop("Get started", "get-started.png"),
            { find: { elementText: "Learn more", moveTo: true } },
            crop("Learn more", "learn-more.png"),
          ],
        },
      ],
    };
    const tempFilePath = path.join(tempDir, "crop-sticky.spec.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(spec, null, 2));
    try {
      const result = await runTests({ input: tempFilePath, logLevel: "silent", ...NO_AUTO_CAPTURE });
      const context = result.specs[0].tests[0].contexts.find((c) => c.steps && c.steps.length);
      assert.ok(context, "expected a context that ran steps");
      for (const step of context.steps) assert.equal(step.result, "PASS", step.resultDescription);
      const { PNG } = await loadHeavyDep("pngjs");
      for (const file of ["get-started.png", "learn-more.png"]) {
        const png = PNG.sync.read(fs.readFileSync(path.join(tempDir, file)));
        let red = 0;
        let blue = 0;
        for (let i = 0; i < png.data.length; i += 4) {
          const [r, g, b] = png.data.subarray(i, i + 3);
          if (r > 200 && g < 60 && b < 60) red++;
          if (b > 200 && r < 60 && g < 60) blue++;
        }
        assert.equal(red, 0, `${file} shows the red header`);
        assert.ok(blue > 0, `${file} doesn't show the blue button`);
      }
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("A find that misses a renamed element reports near matches as drift, with a hint (ADR 01194)", async () => {
    // The page's button says "Start late arrival". A step that still says
    // "Start late" FAILs, so the PASS/SKIPPED fixture gate can't carry it.
    const spec = {
      tests: [
        {
          steps: [
            { goTo: "http://localhost:8092/find-shorthand.html" },
            { find: { elementText: "Start late", timeout: 0 } },
          ],
        },
      ],
    };
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "near-matches-"));
    const tempFilePath = path.join(tempDir, "near-matches.spec.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(spec, null, 2));
    try {
      const result = await runTests({ input: tempFilePath, logLevel: "silent", ...NO_AUTO_CAPTURE });
      const context = result.specs[0].tests[0].contexts.find((c) => c.steps && c.steps.length);
      assert.ok(context, "expected a context that ran steps");
      const miss = context.steps[1];
      assert.equal(miss.result, "FAIL");
      assert.deepEqual(miss.outputs.nearMatches, [
        { text: "Start late arrival", tag: "button", id: "start-late" },
      ]);
      assert.equal(miss.resultCode, "drift");
      assert.equal(miss.resultHint, "Closest match: `Start late arrival`.");
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("Tests skip steps after a failure", async () => {
    const failureTest = {
      tests: [
        {
          steps: [
            {
              runShell: "exit 1", // This step will fail
            },
            {
              runShell:
                "echo 'This step should be skipped if the previous fails'",
            },
          ],
        },
      ],
    };
    // Write the failure test to a temporary file
    const tempFilePath = path.resolve("./test/temp-failure-test.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(failureTest, null, 2));
    const config = { input: tempFilePath, logLevel: "debug" };
    let result;
    try {
      result = await runTests(config);
      assert.equal(result.summary.steps.fail, 1);
      assert.equal(result.summary.steps.skipped, 1);
    } finally {
      // Ensure cleanup even on failure
      fs.unlinkSync(tempFilePath);
    }
  });

  it("A guard `if` false skips the step (with the guard reason) and does NOT skip the following non-guarded step", async () => {
    // Step 1 has an always-false guard -> SKIPPED with the guard reason, action
    // NOT run, stepExecutionFailed NOT tripped. Step 2 has no guard -> still
    // runs and PASSes (proving a guard-skip doesn't cascade like a FAIL).
    const guardTest = {
      tests: [
        {
          steps: [
            {
              if: "$$platform == nonexistentos",
              runShell: "node -e \"process.exit(0)\"",
            },
            {
              runShell: "node -e \"process.exit(0)\"",
            },
          ],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-guard-if-test.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(guardTest, null, 2));
    const config = { input: tempFilePath, logLevel: "debug" };
    let result;
    try {
      result = await runTests(config);
      assert.equal(result.summary.specs.fail, 0);
      const steps = result.specs[0].tests[0].contexts[0].steps;
      assert.equal(steps.length, 2);
      // Step 1: SKIPPED for the guard reason, action not run.
      assert.equal(steps[0].result, "SKIPPED");
      assert.match(
        steps[0].resultDescription,
        /guard `if` condition not met/
      );
      // Step 2: ran (not affected by the guard-skip) and PASSed.
      assert.equal(steps[1].result, "PASS");
      assert.equal(result.summary.steps.skipped, 1);
      assert.equal(result.summary.steps.pass, 1);
      assert.equal(result.summary.steps.fail, 0);
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("Custom assertion FAIL fails the step and skips the rest of the test", async () => {
    // An action that EXECUTES fine (exit 0) but whose custom assertion is false.
    // The custom-assertion FAIL must fail the step, and the existing step-loop
    // FAIL handling must then skip the remaining step.
    const customFailTest = {
      tests: [
        {
          steps: [
            {
              runShell: "node -e \"process.exit(0)\"",
              assertions: "$$outputs.exitCode == 1",
            },
            {
              runShell: "node -e \"process.exit(0)\"",
            },
          ],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-custom-fail-test.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(customFailTest, null, 2));
    const config = { input: tempFilePath, logLevel: "debug" };
    let result;
    try {
      result = await runTests(config);
      assert.equal(result.summary.steps.fail, 1);
      assert.equal(result.summary.steps.skipped, 1);
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("Custom assertion records are SKIPPED when an implicit check already FAILed", async () => {
    // Exit code 1 with exitCodes [0] makes the IMPLICIT check FAIL. The custom
    // assertion must then be SKIPPED (not evaluated), and the step stays FAIL.
    const implicitFailTest = {
      tests: [
        {
          steps: [
            {
              runShell: { command: "node -e \"process.exit(1)\"", exitCodes: [0] },
              assertions: "$$outputs.exitCode == 1",
            },
          ],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-implicit-fail-test.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(implicitFailTest, null, 2));
    const config = { input: tempFilePath, logLevel: "debug" };
    let result;
    try {
      result = await runTests(config);
      assert.equal(result.summary.steps.fail, 1);
      const step = result.specs[0].tests[0].contexts[0].steps[0];
      const custom = (step.assertions || []).filter((a) => a.source === "custom");
      assert.equal(custom.length, 1);
      assert.equal(custom[0].result, "SKIPPED");
      const implicit = (step.assertions || []).filter(
        (a) => a.source === "implicit"
      );
      assert.ok(implicit.some((a) => a.result === "FAIL"));
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("A custom assertion that references $$steps.* warns the author and fails closed (finding 5, PR #394)", async () => {
    // `$$steps.*` is not available to custom assertions yet (steps map is empty),
    // so it resolves to false and the custom assertion FAILs. Parity with the
    // spec/test-scope guardReferencesSteps warning: the runner must emit an
    // author-facing warning rather than silently failing the step.
    const stepsRefTest = {
      tests: [
        {
          steps: [
            {
              stepId: "uses-steps-ref",
              runShell: "node -e \"process.exit(0)\"",
              assertions: "$$steps.prev.outputs.exitCode == 0",
            },
          ],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-custom-steps-ref-test.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(stepsRefTest, null, 2));
    const config = { input: tempFilePath, logLevel: "warning" };
    const logged = [];
    const origLog = console.log;
    console.error = console.log = (...args) => {
      logged.push(args.join(" "));
    };
    let result;
    try {
      result = await runTests(config);
    } finally {
      console.log = origLog;
      console.error = originalConsoleError;
      fs.unlinkSync(tempFilePath);
    }
    // Fails closed: the $$steps.* reference is unresolvable, so the custom
    // assertion FAILs and the step FAILs.
    assert.equal(result.summary.steps.fail, 1);
    // And the author is warned (mentions $$steps.* and the step id).
    const warning = logged.find(
      (l) =>
        l.includes("$$steps.*") &&
        l.includes("uses-steps-ref") &&
        l.toUpperCase().includes("WARNING:")
    );
    assert.ok(
      warning,
      `expected a $$steps.* custom-assertion warning, got:\n${logged.join("\n")}`
    );
  });

  it("A spec-level guard `if` false skips every test/context in the spec (SKIPPED, 0 fail)", async () => {
    // Spec-level guard is false everywhere ($$platform is never nonexistentos).
    // Every test in the spec must be SKIPPED across all contexts, no job runs,
    // and nothing fails.
    const guardSpec = {
      if: "$$platform == nonexistentos",
      tests: [
        { steps: [{ runShell: "node -e \"process.exit(0)\"" }] },
        { steps: [{ runShell: "node -e \"process.exit(0)\"" }] },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-guard-if-spec-test.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(guardSpec, null, 2));
    const config = { input: tempFilePath, logLevel: "debug" };
    let result;
    try {
      result = await runTests(config);
      assert.equal(result.summary.specs.fail, 0);
      const tests = result.specs[0].tests;
      assert.equal(tests.length, 2);
      for (const test of tests) {
        assert.ok(test.contexts.length >= 1);
        for (const ctx of test.contexts) {
          assert.equal(ctx.result, "SKIPPED");
          assert.match(ctx.resultDescription, /spec guard `if` condition not met/);
          assert.deepEqual(ctx.steps, []);
        }
      }
      // No steps ran (every context was skipped before enqueue).
      assert.equal(result.summary.steps.fail, 0);
      assert.equal(result.summary.steps.pass, 0);
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("A test-level guard `if` false skips that test while its sibling runs", async () => {
    // First test has an always-false test guard -> SKIPPED across contexts.
    // Sibling test has no guard -> runs and PASSes. Proves test-level isolation.
    const guardSpec = {
      tests: [
        {
          if: "$$platform == nonexistentos",
          steps: [{ runShell: "node -e \"process.exit(0)\"" }],
        },
        { steps: [{ runShell: "node -e \"process.exit(0)\"" }] },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-guard-if-test-test.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(guardSpec, null, 2));
    const config = { input: tempFilePath, logLevel: "debug" };
    let result;
    try {
      result = await runTests(config);
      assert.equal(result.summary.specs.fail, 0);
      const tests = result.specs[0].tests;
      assert.equal(tests.length, 2);
      // First test: every context SKIPPED for the test-guard reason, no steps.
      for (const ctx of tests[0].contexts) {
        assert.equal(ctx.result, "SKIPPED");
        assert.match(ctx.resultDescription, /test guard `if` condition not met/);
        assert.deepEqual(ctx.steps, []);
      }
      // Sibling test: ran and PASSed.
      assert.ok(tests[1].contexts.some((c) => c.result === "PASS"));
      assert.ok(tests[1].contexts.some((c) => (c.steps || []).length > 0));
      assert.equal(result.summary.steps.fail, 0);
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("Test skips when unsafe and unsafe is disallowed", async () => {
    const unsafeTest = {
      tests: [
        {
          steps: [
            {
              runShell: "echo 'This step is unsafe'",
              unsafe: true, // Marked as potentially unsafe
            },
          ],
        },
      ],
    };
    // Write the unsafe test to a temporary file
    const tempFilePath = path.resolve("./test/temp-unsafe-test.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(unsafeTest, null, 2));
    const config = {
      input: tempFilePath,
      logLevel: "debug",
      allowUnsafeSteps: false,
    };
    let result;
    try {
      result = await runTests(config);
      assert.equal(result.summary.specs.fail, 0);
      assert.equal(result.summary.specs.skipped, 1);
    } finally {
      // Ensure cleanup even on failure
      fs.unlinkSync(tempFilePath);
    }
  });

  it("Test is marked as skipped when all contexts are skipped", async () => {
    // Create a spec with a context for a different platform than the current one.
    // The resolver will generate a context that doesn't match the current platform,
    // which will cause it to be skipped.
    const currentPlatform = os.platform();
    const targetPlatform = currentPlatform === "win32" ? "linux" : "windows";

    const allContextsSkippedTest = {
      id: "test-all-contexts-skipped",
      contexts: [
        {
          app: { name: "firefox" },
          platforms: [targetPlatform], // Will be skipped on current platform
        },
      ],
      tests: [
        {
          id: "test-1",
          steps: [
            {
              action: "runShell",
              command: "echo 'This should not run'",
            },
          ],
        },
      ],
    };

    // Write the test to a temporary file
    const tempFilePath = path.resolve("./test/temp-all-contexts-skipped.json");
    fs.writeFileSync(
      tempFilePath,
      JSON.stringify(allContextsSkippedTest, null, 2)
    );
    const config = {
      input: tempFilePath,
      logLevel: "silent",
    };
    let result;
    try {
      result = await runTests(config);
      // Verify that the test is marked as skipped, not passed
      assert.equal(result.summary.tests.skipped, 1);
      assert.equal(result.summary.tests.pass, 0);
      assert.equal(result.summary.specs.skipped, 1);
      assert.equal(result.summary.specs.pass, 0);
      assert.equal(result.summary.contexts.skipped, 1);
      assert.match(result.specs[0].tests[0].contexts[0].resultDescription, /^Skipped: this system can't run a `(windows|mac|linux)` context\.$/);
      assert.equal(result.specs[0].result, "SKIPPED");
      assert.equal(result.specs[0].tests[0].result, "SKIPPED");
      assert.equal(result.specs[0].tests[0].contexts[0].result, "SKIPPED");
    } finally {
      // Ensure cleanup even on failure
      fs.unlinkSync(tempFilePath);
    }
  });

  it("a skipped stopRecord reports no recording outputs", async function () {
    // stopRecord with no active recording SKIPs deterministically on every
    // platform, headed or headless. Skip paths must not report `outputs` —
    // recording metadata (recordingPath, duration, ...) is only set when a
    // file was actually produced.
    const spec = {
      tests: [
        {
          testId: "skipped-recording-outputs",
          steps: [{ goTo: "http://localhost:8092" }, { stopRecord: true }],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-skipped-record-outputs.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(spec, null, 2));
    const config = { input: tempFilePath, logLevel: "silent" };
    try {
      const result = await runTests(config);
      assert.equal(result.summary.specs.fail, 0);
      const steps = result.specs[0].tests[0].contexts[0].steps;
      const stopStep = steps.find((s) => typeof s.stopRecord !== "undefined");
      assert.ok(stopStep, "stopRecord step should be reported");
      assert.equal(stopStep.result, "SKIPPED");
      assert.equal(
        stopStep.outputs,
        undefined,
        "a skipped stopRecord must not report recording outputs"
      );
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("autoRecord/record name conflict skips the whole test before any step runs", async function () {
    // A `record` step that reuses a recording `name` while one with that name
    // is still active is caught by the static Phase-1 preflight, which skips
    // the test (all contexts) with a clear reason — no driver is started, so
    // this is deterministic on every platform.
    const conflictSpec = {
      tests: [
        {
          testId: "dup-name-conflict",
          steps: [
            { goTo: "http://localhost:8092" },
            { record: { path: "dup-1.mp4", name: "dup", engine: "ffmpeg", overwrite: "true" } },
            { record: { path: "dup-2.mp4", name: "dup", engine: "ffmpeg", overwrite: "true" } },
            { stopRecord: "dup" },
          ],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-record-name-conflict.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(conflictSpec, null, 2));
    const config = { input: tempFilePath, logLevel: "silent" };
    let result;
    try {
      result = await runTests(config);
      assert.equal(result.summary.specs.fail, 0, "conflict must not fail the spec");
      assert.equal(result.summary.tests.skipped, 1, "exactly the one conflicting test should be skipped");
      assert.equal(result.summary.tests.pass, 0, "the conflicting test must not pass");
      const ctx = result.specs[0].tests[0].contexts[0];
      assert.equal(ctx.result, "SKIPPED");
      assert.match(
        ctx.resultDescription,
        /^Skipped: recording name `dup` is reused/,
        `expected the skip reason to name the conflict, got: ${ctx.resultDescription}`
      );
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  // autoRecord precedence (config > spec > test) end-to-end through runTests.
  // The context's `autoRecording` proves whether autoRecord resolved true for
  // the context, whatever the recording's own result on this host.
  const hasSyntheticRecord = (result) =>
    Boolean(result?.specs?.[0]?.tests?.[0]?.contexts?.[0]?.autoRecording);

  // The automatic recording is the context's field, not a step (ADR 01179).
  describe("the automatic recording's report", function () {
    let tempDir;
    const runSpec = async (spec) => {
      const input = path.join(tempDir, "spec.json");
      fs.writeFileSync(input, JSON.stringify(spec, null, 2));
      return runTests({ input, logLevel: "silent", outputDir: tempDir, autoScreenshot: false });
    };
    // This host only, so the run has one context.
    const hostPlatform = { win32: "windows", darwin: "mac" }[process.platform] ?? "linux";
    const headlessChrome = [{ platforms: [hostPlatform], browsers: { name: "chrome", headless: true } }];

    // A default run outside CI: in CI, unset autoRecord is off (ADR 01251).
    let savedCI;
    beforeEach(function () {
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-auto-recording-"));
      savedCI = process.env.CI;
      delete process.env.CI;
    });
    afterEach(function () {
      fs.rmSync(tempDir, { recursive: true, force: true });
      if (savedCI !== undefined) process.env.CI = savedCI;
    });

    it("reports a default run's recording on its context, with no synthetic step or marker", async function () {
      this.retries(2);
      const result = await runSpec({
        tests: [
          {
            runOn: headlessChrome,
            steps: [
              { stepId: "open", goTo: "http://localhost:8092" },
              { stepId: "body", find: { selector: "body", timeout: 5000 } },
            ],
          },
        ],
      });
      const context = result.specs[0].tests[0].contexts[0];
      assert.equal(context.result, "PASS");
      assert.deepEqual(context.steps.map((s) => s.stepId), ["open", "body"]);
      assert.deepEqual(result.summary.steps, { pass: 2, fail: 0, warning: 0, skipped: 0 });

      const recording = context.autoRecording;
      assert.equal(recording.result, "PASS", recording.resultDescription);
      assert.equal(recording.resultDescription, undefined);
      assert.equal(path.isAbsolute(recording.recordingPath), false);
      assert.equal(recording.recordingPath.includes("\\"), false);
      assert.ok(fs.existsSync(path.join(result.runDir, recording.recordingPath)), "its MP4 exists under runDir");
      assert.equal(recording.format, "mp4");
      assert.equal(typeof recording.duration, "number");
      assert.ok(recording.startedAt);
      assert.doesNotMatch(JSON.stringify(result), /__autoRecord|~autorecord/);
    });

    // DR1: the recording doesn't make a test that skipped everything look like
    // it ran. A tab that never drew anything may have no video to save, so the
    // recording's own result isn't pinned here; the "the roll-up" block in
    // run-artifacts.test.js pins each result's effect.
    it("leaves an all-SKIPPED context SKIPPED", async function () {
      this.retries(2);
      const result = await runSpec({
        tests: [
          {
            runOn: headlessChrome,
            steps: [{ stepId: "guarded", goTo: "http://localhost:8092", if: "false" }],
          },
        ],
      });
      const context = result.specs[0].tests[0].contexts[0];
      assert.ok(["PASS", "SKIPPED"].includes(context.autoRecording.result), JSON.stringify(context.autoRecording));
      assert.deepEqual(context.steps.map((s) => s.result), ["SKIPPED"]);
      assert.equal(context.result, "SKIPPED");
      assert.deepEqual(result.summary.contexts, { pass: 0, fail: 0, warning: 0, skipped: 1 });
    });
  });

  it("goTo FAILs a navigation that outlives `timeout` and retries on a fresh session (ADR 01252)", async function () {
    const spec = {
      tests: [
        {
          runOn: [
            {
              platforms: ["windows", "mac", "linux"],
              browsers: [{ name: "chrome", headless: true }],
            },
          ],
          steps: [{ goTo: { url: "http://localhost:8092/slow", timeout: 1000 } }],
        },
      ],
    };
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "goto-nav-timeout-"));
    const tempFilePath = path.join(tempDir, "spec.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(spec, null, 2));
    try {
      const result = await runTests({ input: tempFilePath, outputDir: tempDir, logLevel: "silent", retries: 1 });
      const context = result.specs[0].tests[0].contexts.find((c) => c.result !== "SKIPPED");
      const [step] = context.steps;
      assert.equal(context.result, "FAIL");
      assert.equal(
        step.resultDescription,
        "Couldn't open URL: the page didn't load within `timeout` (1000 ms). Raise `timeout` if the page is slow."
      );
      assert.equal(context.retries, 1, "the timed-out navigation retried once on a fresh session");
      // Wall-clock, so a Windows CI runner freeze (ADR 01105) could fail it.
      // The message above already proves the timeout fired.
      if (!freezeAllowanceMs(process.platform, process.env)) {
        assert.ok(step.durationMs < 5000, `step took ${step.durationMs} ms`);
      }
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("a timed-out navigation stops the test even under `onFail: continue` (ADR 01252)", async function () {
    // The next step would queue behind the stuck navigate command.
    const spec = {
      tests: [
        {
          runOn: [
            {
              platforms: ["windows", "mac", "linux"],
              browsers: [{ name: "chrome", headless: true }],
            },
          ],
          steps: [
            { goTo: { url: "http://localhost:8092/slow", timeout: 1000 }, onFail: [{ continue: true }] },
            { runBrowserScript: { script: "return 1;" } },
          ],
        },
      ],
    };
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "goto-nav-timeout-continue-"));
    const tempFilePath = path.join(tempDir, "spec.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(spec, null, 2));
    try {
      const result = await runTests({ input: tempFilePath, outputDir: tempDir, logLevel: "silent", retries: 1, autoRecord: false });
      const context = result.specs[0].tests[0].contexts.find((c) => c.result !== "SKIPPED");
      assert.deepEqual(
        context.steps.map((s) => s.result),
        ["FAIL", "SKIPPED"],
        JSON.stringify(context.steps.map((s) => s.resultDescription))
      );
      assert.equal(context.retries, 1);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("a timed-out navigation skips browser cleanup steps but runs the rest (ADR 01252)", async function () {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "goto-nav-timeout-after-"));
    fs.writeFileSync(
      path.join(tempDir, "cleanup.json"),
      JSON.stringify({
        tests: [
          {
            steps: [
              { runBrowserScript: { script: "return 1;" } },
              { type: { keys: "x", surface: { process: "cleanup-proc" } } },
              { runShell: "node -e 0" },
            ],
          },
        ],
      })
    );
    const spec = {
      tests: [
        {
          after: "cleanup.json",
          runOn: [
            {
              platforms: ["windows", "mac", "linux"],
              browsers: [{ name: "chrome", headless: true }],
            },
          ],
          steps: [{ goTo: { url: "http://localhost:8092/slow", timeout: 1000 } }],
        },
      ],
    };
    const tempFilePath = path.join(tempDir, "spec.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(spec, null, 2));
    try {
      const result = await runTests({ input: tempFilePath, outputDir: tempDir, logLevel: "silent", retries: 0, autoRecord: false });
      const context = result.specs[0].tests[0].contexts.find((c) => c.result !== "SKIPPED");
      const stuck = "Skipped: the browser is stuck on a navigation that outlived `timeout`.";
      const descriptions = context.steps.map((s) => s.resultDescription);
      assert.equal(context.steps[1].result, "SKIPPED", JSON.stringify(descriptions));
      assert.equal(descriptions[1], stuck);
      // A step that targets a process isn't held back by the stuck browser.
      assert.notEqual(descriptions[2], stuck);
      assert.equal(context.steps[3].result, "PASS", JSON.stringify(descriptions));
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("autoRecord config-level injects a synthetic recording end-to-end", async function () {
    this.retries(2); // browser startup between sequential runTests calls can be flaky
    const spec = {
      tests: [
        {
          steps: [
            { goTo: "http://localhost:8092" },
            { find: { selector: "body", timeout: 5000 } },
          ],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-autorecord-config.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(spec, null, 2));
    // autoRecord set ONLY at the config level (no spec/test fields).
    const config = { input: tempFilePath, logLevel: "silent", autoRecord: true };
    try {
      const result = await runTests(config);
      // Explicit `autoRecord: true` is strict: a recording this host can't
      // start or save FAILs the context. That's host-dependent (#955) and
      // pinned elsewhere, so gate on the authored steps, not the spec result.
      const context = result.specs?.[0]?.tests?.[0]?.contexts?.[0];
      assert.deepEqual(
        context?.steps?.map((s) => s.result),
        ["PASS", "PASS"],
        JSON.stringify({ steps: context?.steps?.map((s) => s.resultDescription), autoRecording: context?.autoRecording })
      );
      assert.ok(
        hasSyntheticRecord(result),
        "config-level autoRecord should inject the synthetic recording step"
      );
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("autoRecord test-level false overrides spec-level true end-to-end", async function () {
    this.retries(2);
    const spec = {
      autoRecord: true, // spec level on
      tests: [
        {
          autoRecord: false, // test level wins → no synthetic recording
          steps: [
            { goTo: "http://localhost:8092" },
            { find: { selector: "body", timeout: 5000 } },
          ],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-autorecord-precedence.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(spec, null, 2));
    const config = { input: tempFilePath, logLevel: "silent" };
    try {
      const result = await runTests(config);
      assert.equal(result.summary.specs.fail, 0);
      assert.ok(
        !hasSyntheticRecord(result),
        "test-level autoRecord:false should override spec-level true (no synthetic recording)"
      );
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("runShell regression test returns WARNING when variation exceeds threshold", async () => {
    // Create a test file path
    const outputFilePath = path.resolve("./test/temp-regression-output.txt");

    // Create initial file with content
    fs.writeFileSync(outputFilePath, "initial content");

    const regressionTest = {
      tests: [
        {
          steps: [
            {
              runShell: {
                command: "echo",
                args: ["completely different content"],
                path: outputFilePath,
                maxVariation: 0.1,
                overwrite: "aboveVariation",
              },
            },
          ],
        },
      ],
    };

    const tempFilePath = path.resolve("./test/temp-regression-test.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(regressionTest, null, 2));
    const config = { input: tempFilePath, logLevel: "silent" };
    let result;
    try {
      result = await runTests(config);
      // Verify that the step is marked as WARNING, not FAIL
      assert.equal(result.summary.steps.warning, 1);
      assert.equal(result.summary.steps.fail, 0);
      assert.equal(
        result.specs[0].tests[0].contexts[0].steps[0].result,
        "WARNING"
      );
    } finally {
      // Ensure cleanup even on failure
      fs.unlinkSync(tempFilePath);
      if (fs.existsSync(outputFilePath)) {
        fs.unlinkSync(outputFilePath);
      }
    }
  });

  it("runShell carries articulated assertion records into the report", async function () {
    // Phase 4a.1: a successful runShell step emits implicit assertion records
    // (exitCode, stdio) that the runner rolls up into the step result and the
    // existing report spread carries through under `step.assertions`.
    const assertionSpec = {
      tests: [
        {
          steps: [
            {
              runShell: {
                command: "echo",
                args: ["needle-in-haystack"],
                exitCodes: [0],
                stdio: "needle",
              },
            },
          ],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-runshell-assertions.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(assertionSpec, null, 2));
    const config = { input: tempFilePath, logLevel: "silent" };
    let result;
    try {
      result = await runTests(config);
      assert.equal(result.summary.steps.fail, 0);
      assert.equal(result.summary.steps.pass, 1);
      const step = result.specs[0].tests[0].contexts[0].steps[0];
      assert.equal(step.result, "PASS");
      assert.ok(Array.isArray(step.assertions), "step should carry assertions");
      // Unified model: statements are runtime $$ expressions evaluated by the
      // shared engine; expected/actual are vestigial and omitted.
      const exit = step.assertions.find((a) =>
        a.statement.includes("exitCode")
      );
      assert.ok(exit, "expected an exitCode assertion record");
      assert.equal(exit.source, "implicit");
      assert.equal(exit.result, "PASS");
      assert.equal(exit.statement, "$$outputs.exitCode oneOf [0]");
      const stdio = step.assertions.find((a) =>
        a.statement.includes("stdioMatches")
      );
      assert.ok(stdio, "expected a stdio assertion record");
      assert.equal(stdio.result, "PASS");
      assert.equal(stdio.statement, "$$outputs.stdioMatches == true");
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("screenshot regression test returns WARNING when variation exceeds threshold", async function () {
    this.retries(2); // Browser driver startup can be flaky between sequential runTests calls
    // Create a test screenshot path
    const screenshotPath = path.resolve(
      "./test/temp-regression-screenshot.png"
    );
    const screenshotDir = path.dirname(screenshotPath);

    // Ensure directory exists
    if (!fs.existsSync(screenshotDir)) {
      fs.mkdirSync(screenshotDir, { recursive: true });
    }

    // First, create an initial screenshot
    const initialTest = {
      tests: [
        {
          steps: [
            {
              goTo: "http://localhost:8092",
            },
            {
              screenshot: {
                path: screenshotPath,
                maxVariation: 0.05,
                overwrite: "false",
              },
            },
          ],
        },
      ],
    };

    const tempInitialFilePath = path.resolve(
      "./test/temp-initial-screenshot-test.json"
    );
    fs.writeFileSync(tempInitialFilePath, JSON.stringify(initialTest, null, 2));
    const initialConfig = { input: tempInitialFilePath, logLevel: "silent", ...NO_AUTO_CAPTURE };

    try {
      // Run initial test to create the baseline screenshot
      await runTests(initialConfig);

      // Now create a test that navigates to a different page to create variation
      const regressionTest = {
        tests: [
          {
            steps: [
              {
                goTo: "http://localhost:8092/drag-drop-test.html",
              },
              {
                screenshot: {
                  path: screenshotPath,
                  maxVariation: 0.05,
                  overwrite: "aboveVariation",
                },
              },
            ],
          },
        ],
      };

      const tempFilePath = path.resolve(
        "./test/temp-screenshot-regression-test.json"
      );
      fs.writeFileSync(tempFilePath, JSON.stringify(regressionTest, null, 2));
      const config = { input: tempFilePath, logLevel: "silent", ...NO_AUTO_CAPTURE };

      const result = await runTests(config);

      // Verify that the step is marked as WARNING, not FAIL
      assert.equal(result.summary.steps.warning, 1);
      assert.equal(result.summary.steps.fail, 0);
      assert.equal(
        result.specs[0].tests[0].contexts[0].steps[1].result,
        "WARNING"
      );

      // Cleanup test files
      fs.unlinkSync(tempFilePath);
      fs.unlinkSync(tempInitialFilePath);
    } finally {
      // Ensure cleanup even on failure
      if (fs.existsSync(tempInitialFilePath)) {
        fs.unlinkSync(tempInitialFilePath);
      }
      if (fs.existsSync(screenshotPath)) {
        fs.unlinkSync(screenshotPath);
      }
    }
  });

  it("runBrowserScript: unsafe step runs when allowed, output mismatch FAILs, timeout FAILs", async function () {
    this.retries(2); // Browser driver startup can be flaky between sequential runTests calls
    const spec = {
      tests: [
        {
          // Test 0: an unsafe runBrowserScript runs when allowUnsafeSteps is true.
          steps: [
            { goTo: "http://localhost:8092" },
            { unsafe: true, runBrowserScript: { script: "return 1 + 1;", output: "2" } },
          ],
        },
        {
          // Test 1: an output assertion that can't match -> FAIL.
          steps: [
            { goTo: "http://localhost:8092" },
            { runBrowserScript: { script: "return 'actual';", output: "expected-but-absent" } },
          ],
        },
        {
          // Test 2: a script that runs past its timeout -> FAIL.
          steps: [
            { goTo: "http://localhost:8092" },
            {
              runBrowserScript: {
                script: "const start = Date.now(); while (Date.now() - start < 4000) {} return true;",
                timeout: 1000,
              },
            },
          ],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-runbrowserscript-edge.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(spec, null, 2));
    const config = { input: tempFilePath, logLevel: "silent", ...NO_AUTO_CAPTURE, allowUnsafeSteps: true };
    try {
      const result = await runTests(config);
      const tests = result.specs[0].tests;
      // Unsafe step ran (not skipped) and passed.
      assert.equal(tests[0].contexts[0].steps[1].result, "PASS");
      // Output mismatch failed.
      assert.equal(tests[1].contexts[0].steps[1].result, "FAIL");
      // Timeout failed.
      assert.equal(tests[2].contexts[0].steps[1].result, "FAIL");
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("runBrowserScript honors `directory` for the snapshot path", async function () {
    this.retries(2); // Browser driver startup can be flaky between sequential runTests calls
    const dir = path.resolve("./test/temp-rbs-dir");
    fs.rmSync(dir, { recursive: true, force: true });
    const strayAtCwd = path.resolve("./rbs-dir-output.txt");
    const spec = {
      tests: [
        {
          steps: [
            { goTo: "http://localhost:8092" },
            {
              runBrowserScript: {
                script: "return 'dir-test-value';",
                path: "rbs-dir-output.txt",
                directory: dir,
              },
            },
          ],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-rbs-dir-spec.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(spec, null, 2));
    const config = { input: tempFilePath, logLevel: "silent" };
    try {
      const result = await runTests(config);
      assert.equal(result.summary.steps.fail, 0);
      // The output lands under `directory` (resolved upstream in files.ts), not cwd.
      assert.equal(
        fs.existsSync(path.join(dir, "rbs-dir-output.txt")),
        true,
        "snapshot should be written under `directory`"
      );
      assert.equal(
        fs.existsSync(strayAtCwd),
        false,
        "snapshot should not be written to the working directory"
      );
    } finally {
      fs.rmSync(tempFilePath, { force: true });
      fs.rmSync(dir, { recursive: true, force: true });
      fs.rmSync(strayAtCwd, { force: true });
    }
  });

  it("runBrowserScript snapshot returns WARNING when variation exceeds threshold and rewrites the file", async function () {
    this.retries(2); // Browser driver startup can be flaky between sequential runTests calls
    const outputFilePath = path.resolve("./test/temp-rbs-snapshot.txt");
    fs.writeFileSync(outputFilePath, "initial content");

    const spec = {
      tests: [
        {
          steps: [
            { goTo: "http://localhost:8092" },
            {
              runBrowserScript: {
                script: "return 'completely different return value';",
                path: outputFilePath,
                maxVariation: 0.1,
                overwrite: "aboveVariation",
              },
            },
          ],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-rbs-snapshot-test.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(spec, null, 2));
    const config = { input: tempFilePath, logLevel: "silent", ...NO_AUTO_CAPTURE };
    try {
      const result = await runTests(config);
      assert.equal(result.summary.steps.warning, 1);
      assert.equal(result.summary.steps.fail, 0);
      assert.equal(
        result.specs[0].tests[0].contexts[0].steps[1].result,
        "WARNING"
      );
      // overwrite: "aboveVariation" should have rewritten the file.
      assert.equal(
        fs.readFileSync(outputFilePath, "utf8"),
        "completely different return value"
      );
    } finally {
      fs.unlinkSync(tempFilePath);
      if (fs.existsSync(outputFilePath)) {
        fs.unlinkSync(outputFilePath);
      }
    }
  });
});

describe("Intelligent goTo behavior", function () {
  // 10 minutes for all goTo timeout tests combined
  this.timeout(600000);
  it("goTo fails with timeout on network idle, DOM idle, and element finding checks", async () => {
    const goToTimeoutSpec = {
      tests: [
        {
          steps: [
            {
              goTo: {
                url: "http://localhost:8092/waitUntil-test-network-forever.html",
                timeout: 5000,
                waitUntil: { networkIdleTime: 500 },
              },
            },
          ],
        },
        {
          steps: [
            {
              goTo: {
                url: "http://localhost:8092/waitUntil-test-dom-mutations-forever.html",
                timeout: 5000,
                waitUntil: { domIdleTime: 500 },
              },
            },
          ],
        },
        {
          steps: [
            {
              goTo: {
                url: "http://localhost:8092/index.html",
                timeout: 5000,
                waitUntil: {
                  find: { selector: ".nonexistent-element-that-will-never-appear" },
                },
              },
            },
          ],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-goto-timeout-tests.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(goToTimeoutSpec, null, 2));
    const config = { input: tempFilePath, logLevel: "silent" };
    let result;
    try {
      result = await runTests(config);
      assert.equal(result.summary.steps.fail, 3, "All 3 goTo timeout steps should fail");
      assert.equal(result.summary.tests.fail, 3, "All 3 goTo timeout tests should fail");
    } finally {
      if (fs.existsSync(tempFilePath)) fs.unlinkSync(tempFilePath);
    }
  });
});

describe("browserJobCount() Appium pool sizing", function () {
  let browserJobCount;
  before(async function () {
    const testsModule = await import("../dist/core/tests.js");
    browserJobCount = testsModule.browserJobCount;
  });

  it("counts only contexts whose steps need a browser, excluding app-only and driver-free jobs", function () {
    const jobs = [
      // Browser context: a `find` with a CSS selector needs a real browser.
      { context: { steps: [{ find: { selector: ".ready" } }] } },
      // App-only context: startSurface + an app-targeted find run on the app
      // session's own Appium server — no browser pool server is ever acquired.
      {
        context: {
          steps: [
            { startSurface: { app: "charmap" } },
            { find: { elementText: "Select", surface: { app: "charmap" } } },
          ],
        },
      },
      // Driver-free context: pure shell, no Appium at all.
      { context: { steps: [{ runShell: { command: "echo hi" } }] } },
    ];
    // Only the first context sizes the browser pool. Sizing with the old
    // isDriverRequired predicate would have wrongly counted the app-only
    // context and started an idle browser Appium server.
    assert.equal(browserJobCount(jobs), 1);
  });

  it("tolerates stepless or malformed jobs without throwing", function () {
    assert.equal(browserJobCount([]), 0);
    assert.equal(browserJobCount([{ context: {} }, { context: { steps: [] } }, {}]), 0);
  });

  it("excludes surface-less interaction steps when the test opens a non-browser surface (ADR 01081)", function () {
    const jobs = [
      // App-only test with surface-less steps: they route to the active app
      // at runtime, so no browser pool server is needed.
      {
        context: {
          steps: [
            { startSurface: { app: "charmap" } },
            { find: { elementText: "Select" } },
            { screenshot: true },
          ],
        },
      },
      // Process-only test with a surface-less type: routes to the process.
      {
        context: {
          steps: [
            { startSurface: { process: "node repl.js", name: "repl" } },
            { type: ["hello"] },
          ],
        },
      },
      // Explicit process targeting also never needs a browser.
      {
        context: {
          steps: [{ type: { keys: ["hi"], surface: { process: "repl" } } }],
        },
      },
      // Mixed: a goTo still requires the browser even with an app signal.
      {
        context: {
          steps: [
            { startSurface: { app: "charmap" } },
            { goTo: "https://x.test" },
            { find: "Ready" },
          ],
        },
      },
      // No non-browser signal: a surface-less find keeps requiring a browser.
      { context: { steps: [{ find: "Ready" }] } },
    ];
    assert.equal(browserJobCount(jobs), 2);
  });

  it("counts a context whose only browser touch is a startSurface browser descriptor (Phase 6)", function () {
    const jobs = [
      { context: { steps: [{ startSurface: { browser: "chrome" } }] } },
      // Process- and app-only startSurface forms never size the browser pool.
      { context: { steps: [{ startSurface: { process: "srv", name: "srv" } }] } },
      { context: { steps: [{ startSurface: { app: "charmap" } }] } },
      // Array form: one browser descriptor among others still counts once.
      {
        context: {
          steps: [
            {
              startSurface: [
                { app: "charmap" },
                { browser: "firefox", name: "admin" },
              ],
            },
          ],
        },
      },
    ];
    assert.equal(browserJobCount(jobs), 2);
  });
});

describe("collectDeviceDescriptors() device planning", function () {
  let collectDeviceDescriptors;
  before(async function () {
    const testsModule = await import("../dist/core/tests.js");
    collectDeviceDescriptors = testsModule.collectDeviceDescriptors;
  });

  it("collects each app descriptor's device across object and parallel array forms (Phase 6)", function () {
    const context = {
      steps: [
        { startSurface: { app: "com.example.a", device: "pixel" } },
        {
          startSurface: [
            { app: "com.example.b", device: { platform: "android", name: "tab" } },
            // Non-app descriptors have no device and contribute nothing.
            { browser: "chrome" },
            { process: "srv", name: "srv" },
          ],
        },
      ],
    };
    assert.deepEqual(collectDeviceDescriptors(context), [
      "pixel",
      { platform: "android", name: "tab" },
    ]);
  });

  it("falls back to [undefined] so a test with no explicit device still validates the default", function () {
    assert.deepEqual(collectDeviceDescriptors({ steps: [] }), [undefined]);
    // A device-less app descriptor still contributes its (undefined) slot —
    // the context default / auto device.
    assert.deepEqual(
      collectDeviceDescriptors({
        steps: [{ startSurface: { app: "com.example.a" } }],
      }),
      [undefined]
    );
  });

  it("falls back to [undefined] for a parallel array with only browser/process descriptors (no app boots a device)", function () {
    assert.deepEqual(
      collectDeviceDescriptors({
        steps: [
          {
            startSurface: [
              { browser: "chrome" },
              { process: "srv", name: "srv" },
            ],
          },
        ],
      }),
      [undefined]
    );
  });
});

describe("getRunner() function", function () {
  // 5 minutes per test
  this.timeout(300000);

  // Every test here drives a real Appium + Chromium session (or a runTests
  // browser flow). On constrained CI runners — notably windows-latest — that
  // session can crash shortly after launch, surfacing as an ECONNREFUSED on
  // teardown: a transient infra flake, not a getRunner defect. Retry like the
  // sibling browser suites above (this.retries(2) on the runTests cases).
  // Retries only re-run on failure, so a deterministic bug still fails all
  // attempts — this heals a one-off session death without masking a real
  // regression.
  //
  // These retries never covered the OTHER historical signature here, an empty
  // getTitle() from a session still parked on `data:,`: each attempt starts a
  // fresh session that can park again. That one is now handled in product code
  // (ADR 01102), so a recurrence is a real regression, not a flake.
  this.retries(2);

  // Report WHERE the session actually was whenever a title assertion fails.
  // The historical signature was a bare "first runner should work" with an
  // empty title, which cannot distinguish a session parked on Chromium's
  // initial blank document (`data:,`, ADR 01084/01088/01102) from one that
  // died, and the two need opposite fixes. Reading the URL can itself throw on
  // a dead session, so that case is reported rather than swallowed.
  const sessionLocation = async (runner) => {
    try {
      return await runner.getUrl();
    } catch (error) {
      return `<getUrl failed: ${error.message}>`;
    }
  };

  let getRunner;

  before(async function () {
    const testsModule = await import("../dist/core/tests.js");
    getRunner = testsModule.getRunner;
  });

  it("should create a runner with correct defaults, structure, and state", async function () {
    let cleanup;
    try {
      const result = await getRunner();
      cleanup = result.cleanup;

      // Verify returned object structure
      assert.ok(result.runner, "runner should be defined");
      assert.ok(result.appium, "appium should be defined");
      assert.ok(result.cleanup, "cleanup should be defined");
      assert.ok(result.runStep, "runStep should be defined");
      assert.equal(typeof result.runStep, "function", "runStep should be a function");
      assert.equal(typeof result.cleanup, "function", "cleanup should be a function");

      // Verify runner is functional
      assert.ok(typeof result.runner.url === "function", "runner should have url method");
      assert.ok(typeof result.runner.deleteSession === "function", "runner should have deleteSession method");

      // Verify appium process
      assert.ok(result.appium.pid, "appium should have a PID");
      assert.ok(!result.appium.killed, "appium should be running");

      // Check runner state object initialization
      assert.ok(result.runner.state !== undefined, "runner should have state object");
      assert.strictEqual(result.runner.state.url, "", "initial url should be empty string");
      assert.strictEqual(result.runner.state.x, null, "initial x should be null");
      assert.strictEqual(result.runner.state.y, null, "initial y should be null");

      // Verify default window size (1200x800)
      const size = await result.runner.getWindowSize();
      assert.ok(
        Math.abs(size.width - 1200) <= 10,
        `default width should be close to 1200, got ${size.width}`
      );
      assert.ok(
        Math.abs(size.height - 800) <= 10,
        `default height should be close to 800, got ${size.height}`
      );
    } finally {
      if (cleanup) await cleanup();
    }
  });

  it("should support headless navigation and multiple page operations", async function () {
    let cleanup;
    try {
      const result = await getRunner({ headless: true });
      cleanup = result.cleanup;

      // Verify session is ready
      await result.runner.getTitle();

      // Navigate to test page
      await result.runner.url("http://localhost:8092/index.html");
      const title = await result.runner.getTitle();
      assert.ok(
        title,
        `should get page title in headless mode (session at ${await sessionLocation(result.runner)})`
      );

      // Find elements
      const element = await result.runner.$("body");
      assert.ok(element, "should be able to find elements");

      // Navigate to a second page
      await result.runner.url("http://localhost:8092/drag-drop-test.html");
      const title2 = await result.runner.getTitle();
      assert.ok(
        title2,
        `should navigate to second page (session at ${await sessionLocation(result.runner)})`
      );
    } finally {
      if (cleanup) await cleanup();
    }
  });

  it("should create a non-headless runner when headless=false", async function () {
    let cleanup;
    try {
      const result = await getRunner({ headless: false });
      cleanup = result.cleanup;

      await result.runner.url("http://localhost:8092/index.html");
      const title = await result.runner.getTitle();
      assert.ok(
        title,
        `should be able to navigate and get title in non-headless mode (session at ${await sessionLocation(result.runner)})`
      );
    } finally {
      if (cleanup) await cleanup();
    }
  });

  it("should respect custom width and height", async function () {
    let cleanup;
    try {
      const width = 1024;
      const height = 768;
      const result = await getRunner({ width, height });
      cleanup = result.cleanup;

      const size = await result.runner.getWindowSize();
      assert.ok(
        Math.abs(size.width - width) <= 10,
        `width should be close to ${width}, got ${size.width}`
      );
      assert.ok(
        Math.abs(size.height - height) <= 10,
        `height should be close to ${height}, got ${size.height}`
      );
    } finally {
      if (cleanup) await cleanup();
    }
  });

  it("should accept custom config options", async function () {
    let cleanup;
    try {
      const result = await getRunner({ config: { logLevel: "silent" } });
      cleanup = result.cleanup;

      assert.ok(result.runner, "runner should be created with custom config");
      await result.runner.url("http://localhost:8092/index.html");
      const title = await result.runner.getTitle();
      assert.ok(
        title,
        `should work with custom config (session at ${await sessionLocation(result.runner)})`
      );
    } finally {
      if (cleanup) await cleanup();
    }
  });

  it("navigation leaves Chromium's initial blank document", async function () {
    // getRunner's contract after ADR 01102: once `runner.url()` resolves, the
    // browser has actually left `data:,`. Before the guard the navigation could
    // silently not take, and the empty title that followed named neither the
    // navigation nor the page it never reached (issue #696).
    let cleanup;
    try {
      const result = await getRunner();
      cleanup = result.cleanup;

      await result.runner.url("http://localhost:8092/index.html");
      const landedOn = await result.runner.getUrl();
      assert.ok(
        !/^data:,?$/i.test(String(landedOn).trim()),
        `navigation should have left the blank document, still at ${landedOn}`
      );
      assert.equal(
        await result.runner.getTitle(),
        "Basic HTML Elements Demo",
        `should have loaded the requested page (session at ${landedOn})`
      );
    } finally {
      if (cleanup) await cleanup();
    }
  });

  it("a navigation that never leaves the blank document throws", async function () {
    // Acts out the flake on a real session: make the browser report that it is
    // still on `data:,` no matter what, and the guard must say so instead of
    // resolving and leaving the caller on a blank page. The hermetic unit tests
    // in core-utils-coverage cover the logic; this one pins that the guard is
    // actually attached to the WebdriverIO proxy getRunner hands out, which a
    // fake runner cannot prove.
    let cleanup;
    try {
      const result = await getRunner();
      cleanup = result.cleanup;

      result.runner.overwriteCommand("getUrl", async () => "data:,");
      await assert.rejects(
        () => result.runner.url("http://localhost:8092/index.html"),
        /never left its initial blank document/
      );
    } finally {
      if (cleanup) await cleanup();
    }
  });

  it("should throw error if Chrome is not available", async function () {
    // Requires mocking getAvailableApps - skipping
    this.skip();
  });

  it("cleanup should close session and be idempotent", async function () {
    const result = await getRunner();
    const { runner, appium, cleanup } = result;

    // Verify runner is active
    assert.ok(appium.pid, "Appium should have a PID");
    await runner.url("http://localhost:8092/index.html");

    // First cleanup
    await cleanup();

    // Verify session is closed
    try {
      await runner.getTitle();
      assert.fail("Should have thrown error after cleanup");
    } catch (error) {
      assert.ok(error, "Should throw error when using runner after cleanup");
    }

    // Idempotent: subsequent cleanups should not throw
    await assert.doesNotReject(
      async () => await cleanup(),
      "second cleanup call should not throw"
    );
    await assert.doesNotReject(
      async () => await cleanup(),
      "third cleanup call should not throw"
    );
  });

  it("cleanup should handle already-closed session gracefully", async function () {
    const result = await getRunner();
    const { runner, cleanup } = result;

    // Manually close the session
    await runner.deleteSession();

    // Cleanup should not throw even though session is already closed
    await assert.doesNotReject(
      async () => await cleanup(),
      "cleanup should not throw when session already closed"
    );
  });

  it("should handle multiple sequential runners", async function () {
    // Create first runner
    const result1 = await getRunner();
    await result1.runner.url("http://localhost:8092/index.html");
    const title1 = await result1.runner.getTitle();
    assert.ok(
      title1,
      `first runner should work (session at ${await sessionLocation(result1.runner)})`
    );
    await result1.cleanup();

    // Create second runner after first cleanup
    const result2 = await getRunner();
    await result2.runner.url("http://localhost:8092/index.html");
    const title2 = await result2.runner.getTitle();
    assert.ok(
      title2,
      `second runner should work after first cleanup (session at ${await sessionLocation(result2.runner)})`
    );
    await result2.cleanup();
  });

  it("should handle errors during runner initialization", async function () {
    // Requires mocking driverStart - skipping
    this.skip();
  });

  // --- Routing handlers: onPass/onFail/onWarning/onSkip + continue/stop ---
  // These exercise FAIL/stop control-flow paths the "no spec fails" gate can't
  // express as PASS/SKIPPED fixtures. flow != verdict throughout.

  it("onFail [{continue:true}] runs the next step after a failure (verdict still FAIL)", async () => {
    // Step 1 fails but routes continue -> step 2 still runs and passes. The
    // step stays FAILed, so the test verdict rolls up to FAIL (routing changes
    // flow, never the result).
    const routingTest = {
      tests: [
        {
          steps: [
            {
              runShell: "node -e \"process.exit(1)\"", // fails (exitCode 1)
              onFail: [{ continue: true }],
            },
            { runShell: "node -e \"process.exit(0)\"" }, // should still run
          ],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-routing-onfail-continue.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(routingTest, null, 2));
    const config = { input: tempFilePath, logLevel: "debug" };
    let result;
    try {
      result = await runTests(config);
      const steps = result.specs[0].tests[0].contexts[0].steps;
      assert.equal(steps.length, 2);
      assert.equal(steps[0].result, "FAIL");
      assert.equal(steps[1].result, "PASS"); // ran despite the prior failure
      assert.equal(result.summary.steps.fail, 1);
      assert.equal(result.summary.steps.pass, 1);
      assert.equal(result.summary.steps.skipped, 0);
      // flow != verdict: the test still FAILs.
      assert.equal(result.specs[0].tests[0].result, "FAIL");
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("onPass [{stop:'test'}] halts the test after a passing step", async () => {
    // Step 1 passes but routes stop -> step 2 is SKIPPED with the routing
    // reason (not a failure reason). With a PASS present the test rolls up PASS.
    const routingTest = {
      tests: [
        {
          steps: [
            {
              runShell: "node -e \"process.exit(0)\"",
              onPass: [{ stop: "test" }],
            },
            { runShell: "node -e \"process.exit(0)\"" }, // should be skipped
          ],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-routing-onpass-stop.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(routingTest, null, 2));
    const config = { input: tempFilePath, logLevel: "debug" };
    let result;
    try {
      result = await runTests(config);
      assert.equal(result.summary.specs.fail, 0);
      const steps = result.specs[0].tests[0].contexts[0].steps;
      assert.equal(steps.length, 2);
      assert.equal(steps[0].result, "PASS");
      assert.equal(steps[1].result, "SKIPPED");
      assert.match(steps[1].resultDescription, /routing/);
      assert.equal(result.summary.steps.skipped, 1);
      assert.equal(result.summary.steps.fail, 0);
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("onSkip [{stop:'test'}] after a guard-skipped step halts the rest", async () => {
    // Step 1 is guard-`if` false -> SKIPPED, and its onSkip routes stop -> step
    // 2 is SKIPPED for the routing reason (not the guard reason). All steps
    // SKIPPED -> the test rolls up SKIPPED. Proves a reached-but-skipped step's
    // onSkip handler fires.
    const routingTest = {
      tests: [
        {
          steps: [
            {
              if: "$$platform == nonexistentos", // always false -> SKIPPED
              runShell: "node -e \"process.exit(0)\"",
              onSkip: [{ stop: "test" }],
            },
            { runShell: "node -e \"process.exit(0)\"" }, // should be skipped
          ],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-routing-onskip-stop.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(routingTest, null, 2));
    const config = { input: tempFilePath, logLevel: "debug" };
    let result;
    try {
      result = await runTests(config);
      assert.equal(result.summary.specs.fail, 0);
      const steps = result.specs[0].tests[0].contexts[0].steps;
      assert.equal(steps.length, 2);
      assert.equal(steps[0].result, "SKIPPED");
      assert.match(steps[0].resultDescription, /guard `if` condition not met/);
      assert.equal(steps[1].result, "SKIPPED");
      assert.match(steps[1].resultDescription, /routing/);
      assert.equal(result.summary.steps.fail, 0);
      assert.equal(result.summary.steps.pass, 0);
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("an unsafe step DOWNSTREAM of a stop does NOT fire its onSkip routing", async () => {
    // Invariant: a step that is not reached (downstream of a prior stop) fires
    // NO routing. Step 1 fails -> the test stops (default onFail). Step 2 is
    // unsafe AND carries onSkip:[{stop:'test'}]; because it is downstream of the
    // stop its onSkip must NOT fire. Proof: step 3's skip reason stays the
    // original failure reason ("a prior step failed"), not the routing reason — if
    // step 2's onSkip had fired it would have overwritten the stop reason.
    const t = {
      tests: [
        {
          steps: [
            { runShell: "node -e \"process.exit(1)\"" }, // FAIL -> stop
            {
              unsafe: true,
              runShell: "node -e \"process.exit(0)\"",
              onSkip: [{ stop: "test" }],
            },
            { runShell: "node -e \"process.exit(0)\"" },
          ],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-routing-unsafe-after-stop.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(t, null, 2));
    const config = {
      input: tempFilePath,
      logLevel: "debug",
      allowUnsafeSteps: false,
    };
    let result;
    try {
      result = await runTests(config);
      const steps = result.specs[0].tests[0].contexts[0].steps;
      assert.equal(steps.length, 3);
      assert.equal(steps[0].result, "FAIL");
      // Step 2: skipped for being unsafe (its pre-existing reason), NOT routing.
      assert.equal(steps[1].result, "SKIPPED");
      assert.match(steps[1].resultDescription, /unsafe/);
      // Step 3: still carries the ORIGINAL failure stop reason — proving step 2's
      // onSkip never fired (it would have rewritten the reason to "...routing").
      assert.equal(steps[2].result, "SKIPPED");
      assert.equal(steps[2].resultDescription, "Skipped: a prior step failed.");
      assert.doesNotMatch(steps[2].resultDescription, /routing/);
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  // --- Routing: retry action ---

  it("onSkip retry re-runs a step whose own action returned SKIPPED", async () => {
    // `wait: false` runs and reports SKIPPED, so onSkip's retry re-runs it:
    // 1 initial run + 2 retries.
    const t = { tests: [{ steps: [{ wait: false, onSkip: [{ retry: { limit: 2 } }] }] }] };
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-onskip-retry-"));
    const tempFilePath = path.join(tempDir, "spec.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(t, null, 2));
    try {
      const result = await runTests({ input: tempFilePath, logLevel: "silent" });
      const step = result.specs[0].tests[0].contexts[0].steps[0];
      assert.equal(step.result, "SKIPPED");
      assert.equal(step.attempts, 3);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("onSkip retry doesn't re-run a step skipped before it ran", async () => {
    // A guard-`if`-false step never ran, so its retry entry is passed over and
    // the next entry (stop) applies.
    const t = {
      tests: [
        {
          steps: [
            {
              if: "$$platform == nowhere",
              runShell: "node -e \"process.exit(0)\"",
              onSkip: [{ retry: { limit: 2 } }, { stop: "test" }],
            },
            { runShell: "node -e \"process.exit(0)\"" },
          ],
        },
      ],
    };
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-onskip-guard-retry-"));
    const tempFilePath = path.join(tempDir, "spec.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(t, null, 2));
    try {
      const result = await runTests({ input: tempFilePath, logLevel: "silent" });
      const [guarded, next] = result.specs[0].tests[0].contexts[0].steps;
      assert.equal(guarded.result, "SKIPPED");
      assert.equal(guarded.attempts, undefined);
      assert.equal(next.result, "SKIPPED");
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("onFail retry recovers a transient failure (fails once, passes on retry)", async () => {
    // A counter-file step exits 1 on its first run and 0 on the second.
    // onFail:[{retry:{limit:2}}] re-runs it; the retry passes, so the step is
    // PASS with attempts === 2 (verdict reflects the final attempt).
    const counterFile = path
      .join(os.tmpdir(), `dd-retry-counter-${process.pid}-${Math.floor(performance.now())}.txt`)
      .replace(/\\/g, "/");
    if (fs.existsSync(counterFile)) fs.unlinkSync(counterFile);
    const cmd =
      `node -e "const fs=require('fs');const f='${counterFile}';` +
      `let n=fs.existsSync(f)?Number(fs.readFileSync(f,'utf8')):0;n++;` +
      `fs.writeFileSync(f,String(n));process.exit(n>=2?0:1)"`;
    const t = {
      tests: [
        { steps: [{ runShell: cmd, onFail: [{ retry: { limit: 2 } }] }] },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-routing-retry-recover.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(t, null, 2));
    const config = { input: tempFilePath, logLevel: "debug" };
    let result;
    try {
      result = await runTests(config);
      assert.equal(result.summary.specs.fail, 0);
      const step = result.specs[0].tests[0].contexts[0].steps[0];
      assert.equal(step.result, "PASS");
      assert.equal(step.attempts, 2); // 1 initial + 1 retry
    } finally {
      fs.unlinkSync(tempFilePath);
      if (fs.existsSync(counterFile)) fs.unlinkSync(counterFile);
    }
  });

  it("onFail retry exhausted -> the default (stop) applies", async () => {
    // An always-failing step with retry:{limit:2} runs 3 times total (1 + 2
    // retries), stays FAIL, then the exhausted retry falls to the onFail
    // default (stop) -> the next step is SKIPPED.
    const t = {
      tests: [
        {
          steps: [
            {
              runShell: "node -e \"process.exit(1)\"",
              onFail: [{ retry: { limit: 2 } }],
            },
            { runShell: "node -e \"process.exit(0)\"" },
          ],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-routing-retry-exhaust.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(t, null, 2));
    const config = { input: tempFilePath, logLevel: "debug" };
    let result;
    try {
      result = await runTests(config);
      const steps = result.specs[0].tests[0].contexts[0].steps;
      assert.equal(steps[0].result, "FAIL");
      assert.equal(steps[0].attempts, 3); // 1 initial + 2 retries
      assert.equal(steps[1].result, "SKIPPED"); // default stop after exhaustion
      assert.equal(steps[1].resultDescription, "Skipped: a prior step failed.");
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("onFail [{retry},{continue}] retries then continues when still failing", async () => {
    // After retries are exhausted and the step still FAILs, the trailing
    // {continue:true} entry applies -> the next step still runs.
    const t = {
      tests: [
        {
          steps: [
            {
              runShell: "node -e \"process.exit(1)\"",
              onFail: [{ retry: { limit: 1 } }, { continue: true }],
            },
            { runShell: "node -e \"process.exit(0)\"" },
          ],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-routing-retry-continue.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(t, null, 2));
    const config = { input: tempFilePath, logLevel: "debug" };
    let result;
    try {
      result = await runTests(config);
      const steps = result.specs[0].tests[0].contexts[0].steps;
      assert.equal(steps[0].result, "FAIL");
      assert.equal(steps[0].attempts, 2); // 1 initial + 1 retry
      assert.equal(steps[1].result, "PASS"); // continued past the failure
      // flow != verdict: the test still FAILs.
      assert.equal(result.specs[0].tests[0].result, "FAIL");
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  // --- Routing: goToStep action ---

  it("goToStep forward jump skips an intermediate step", async () => {
    // Step a PASSes and routes goToStep "c" -> step b is never run; step c runs.
    // The report contains a then c (not b), and the verdict is PASS.
    const t = {
      tests: [
        {
          steps: [
            {
              stepId: "a",
              runShell: "node -e \"process.exit(0)\"",
              onPass: [{ goToStep: "c" }],
            },
            { stepId: "b", runShell: "node -e \"process.exit(0)\"" },
            { stepId: "c", runShell: "node -e \"process.exit(0)\"" },
          ],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-routing-gotostep-forward.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(t, null, 2));
    const config = { input: tempFilePath, logLevel: "debug" };
    let result;
    try {
      result = await runTests(config);
      assert.equal(result.summary.specs.fail, 0);
      const steps = result.specs[0].tests[0].contexts[0].steps;
      // Only a and c produced reports — b was jumped over and never reported.
      assert.equal(steps.length, 2);
      assert.equal(steps[0].stepId, "a");
      assert.equal(steps[0].result, "PASS");
      assert.equal(steps[1].stepId, "c");
      assert.equal(steps[1].result, "PASS");
      assert.equal(result.specs[0].tests[0].result, "PASS");
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("goToStep backward jump re-runs a step (records visit===2)", async () => {
    // Step b jumps back to a only on its first visit (a counter file gates it),
    // so a runs twice then execution proceeds forward. The revisited stepId "a"
    // appears >=2 times, and the 2nd report carries visit===2.
    const counterFile = path
      .join(os.tmpdir(), `dd-goto-counter-${process.pid}-${Math.floor(performance.now())}.txt`)
      .replace(/\\/g, "/");
    if (fs.existsSync(counterFile)) fs.unlinkSync(counterFile);
    // b: on first run create the marker file and exit 1 (FAIL -> jump back to a);
    // on the second run the file exists, so exit 0 (PASS -> continue).
    const bCmd = `node -e "const f='${counterFile}';const fs=require('fs');if(fs.existsSync(f)){process.exit(0)}else{fs.writeFileSync(f,'1');process.exit(1)}"`;
    const t = {
      tests: [
        {
          steps: [
            { stepId: "a", runShell: "node -e \"process.exit(0)\"" },
            {
              stepId: "b",
              runShell: bCmd,
              onFail: [{ goToStep: "a" }],
            },
          ],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-routing-gotostep-backward.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(t, null, 2));
    const config = { input: tempFilePath, logLevel: "debug" };
    let result;
    try {
      result = await runTests(config);
      const steps = result.specs[0].tests[0].contexts[0].steps;
      const aReports = steps.filter((s) => s.stepId === "a");
      assert.ok(aReports.length >= 2, `expected a to run >=2 times, got ${aReports.length}`);
      // First visit of a omits `visit`; the 2nd visit records visit===2.
      assert.equal(aReports[0].visit, undefined);
      assert.equal(aReports[1].visit, 2);
      // The final visit of b PASSes, but b's first (recorded) visit FAILed —
      // flow != verdict: the recorded FAIL keeps the test FAILed.
      const bReports = steps.filter((s) => s.stepId === "b");
      assert.equal(bReports[0].result, "FAIL");
      assert.equal(bReports[bReports.length - 1].result, "PASS");
      assert.equal(result.specs[0].tests[0].result, "FAIL");
    } finally {
      fs.unlinkSync(tempFilePath);
      if (fs.existsSync(counterFile)) fs.unlinkSync(counterFile);
    }
  });

  it("goToStep unknown target -> the routing step FAILs + remaining steps SKIPPED, verdict FAIL (no hang)", async () => {
    // Step a routes goToStep to a nonexistent stepId. This is a routing
    // misconfiguration, so step a itself FAILs (ADR 01186: no marker step, so
    // it can't silently report green), the run stops, and step b SKIPs with the
    // unknown-target reason. Verdict rolls up FAIL.
    const t = {
      tests: [
        {
          steps: [
            {
              stepId: "a",
              runShell: "node -e \"process.exit(0)\"",
              onPass: [{ goToStep: "nope" }],
            },
            { stepId: "b", runShell: "node -e \"process.exit(0)\"" },
          ],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-routing-gotostep-unknown.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(t, null, 2));
    const config = { input: tempFilePath, logLevel: "debug" };
    let result;
    try {
      result = await runTests(config);
      const steps = result.specs[0].tests[0].contexts[0].steps;
      // a FAIL (its own reason kept, the routing reason added), then b SKIPPED.
      assert.equal(steps.length, 2);
      assert.equal(steps[0].stepId, "a");
      assert.equal(steps[0].result, "FAIL");
      assert.match(steps[0].resultDescription, /^\S.* Couldn't route to step `nope`: no step has that `stepId`\.$/);
      assert.equal(steps[1].result, "SKIPPED");
      assert.equal(steps[1].resultDescription, "Skipped: routing `goToStep` target `nope` doesn't exist.");
      assert.deepEqual(result.summary.steps, { pass: 0, fail: 1, warning: 0, skipped: 1 });
      // A typo'd goToStep must NOT silently report green.
      assert.equal(result.specs[0].tests[0].result, "FAIL");
      assert.equal(result.summary.specs.fail, 1);
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("goToStep infinite loop is bounded by the visit cap (terminates, verdict FAIL)", async () => {
    // A single step that unconditionally jumps to itself. The fail-safe cap
    // (steps.length * 1000 + 1000 = 2000 for one step) stops it rather than
    // hanging, and FAILs the last visit so the force-terminated cycle reports
    // FAIL instead of green (ADR 01186: no marker step).
    const t = {
      tests: [
        {
          steps: [
            {
              // `wait: 1` (1ms, no process spawn) keeps the 2000-visit cap test
              // fast — a per-visit `runShell` would spawn 2000 node processes.
              stepId: "s",
              wait: 1,
              onPass: [{ goToStep: "s" }],
            },
          ],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-routing-gotostep-loop.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(t, null, 2));
    const config = { input: tempFilePath, logLevel: "debug" };
    let result;
    try {
      result = await runTests(config);
      const steps = result.specs[0].tests[0].contexts[0].steps;
      // The cap (steps.length * 1000 + 1000 = 2000 for one step) bounds the
      // executed visits: 2000 reports, and the last one FAILs when the cap
      // trips. The point is it terminates rather than hanging — and reports
      // FAIL, not green.
      assert.equal(steps.length, 2000);
      assert.ok(
        steps.slice(0, 1999).every((s) => s.result === "PASS"),
        "every visit before the cap PASSes"
      );
      assert.equal(steps[1999].result, "FAIL");
      assert.equal(steps[1999].visit, 2000);
      assert.match(
        steps[1999].resultDescription,
        / Couldn't finish the context: routing ran more than 2000 steps\. Check `goToStep` for a loop\.$/
      );
      assert.equal(result.specs[0].tests[0].result, "FAIL");
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("onSkip goToStep jumps from a guard-`if`-false step", async () => {
    // Step a is guard-skipped and its onSkip routes goToStep "c" -> step b is
    // never run; step c runs and PASSes.
    const t = {
      tests: [
        {
          steps: [
            {
              stepId: "a",
              if: "$$platform == nonexistentos", // always false -> SKIPPED
              runShell: "node -e \"process.exit(0)\"",
              onSkip: [{ goToStep: "c" }],
            },
            { stepId: "b", runShell: "node -e \"process.exit(0)\"" },
            { stepId: "c", runShell: "node -e \"process.exit(0)\"" },
          ],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-routing-gotostep-onskip.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(t, null, 2));
    const config = { input: tempFilePath, logLevel: "debug" };
    let result;
    try {
      result = await runTests(config);
      assert.equal(result.summary.specs.fail, 0);
      const steps = result.specs[0].tests[0].contexts[0].steps;
      // a (SKIPPED, guard) then c (PASS) — b jumped over.
      assert.equal(steps.length, 2);
      assert.equal(steps[0].stepId, "a");
      assert.equal(steps[0].result, "SKIPPED");
      assert.match(steps[0].resultDescription, /guard `if` condition not met/);
      assert.equal(steps[1].stepId, "c");
      assert.equal(steps[1].result, "PASS");
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("onSkip goToStep to an unknown target FAILs the skipped step and rolls up FAIL", async () => {
    // A guard-skipped step with a typo'd goToStep must fail-safe identically to
    // the run-path: the step that routed FAILs, so the verdict is FAIL, not
    // silent green.
    const t = {
      tests: [
        {
          steps: [
            {
              stepId: "a",
              if: "$$platform == nonexistentos", // always false -> SKIPPED
              runShell: "node -e \"process.exit(0)\"",
              onSkip: [{ goToStep: "typo" }],
            },
            { stepId: "b", runShell: "node -e \"process.exit(0)\"" },
          ],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-routing-gotostep-onskip-unknown.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(t, null, 2));
    const config = { input: tempFilePath, logLevel: "debug" };
    let result;
    try {
      result = await runTests(config);
      // The routing step FAILs — typo'd target must not silently pass.
      assert.equal(result.specs[0].tests[0].result, "FAIL");
      assert.equal(result.summary.specs.fail, 1);
      const steps = result.specs[0].tests[0].contexts[0].steps;
      // step a (FAIL, with its skip reason kept) + step b (SKIPPED downstream).
      assert.equal(steps.length, 2);
      assert.equal(steps[0].result, "FAIL");
      assert.match(steps[0].resultDescription, /^Skipped: .* Couldn't route to step `typo`: no step has that `stepId`\.$/);
      assert.equal(steps[1].result, "SKIPPED");
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("onSkip goToStep jumps from an unsafe-blocked step", async () => {
    // Step a is unsafe-skipped (allowUnsafeSteps:false) and its onSkip routes
    // goToStep "c" -> step b is never run; step c runs and PASSes. Exercises the
    // unsafe-branch onSkip path (shares applySkipRouting with the guard path).
    const t = {
      tests: [
        {
          steps: [
            {
              stepId: "a",
              unsafe: true,
              runShell: "node -e \"process.exit(0)\"",
              onSkip: [{ goToStep: "c" }],
            },
            { stepId: "b", runShell: "node -e \"process.exit(0)\"" },
            { stepId: "c", runShell: "node -e \"process.exit(0)\"" },
          ],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-routing-gotostep-unsafe-onskip.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(t, null, 2));
    const config = { input: tempFilePath, logLevel: "debug", allowUnsafeSteps: false };
    let result;
    try {
      result = await runTests(config);
      assert.equal(result.summary.specs.fail, 0);
      const steps = result.specs[0].tests[0].contexts[0].steps;
      // a (SKIPPED, unsafe) then c (PASS) — b jumped over.
      assert.equal(steps.length, 2);
      assert.equal(steps[0].stepId, "a");
      assert.equal(steps[0].result, "SKIPPED");
      assert.match(steps[0].resultDescription, /unsafe/);
      assert.equal(steps[1].stepId, "c");
      assert.equal(steps[1].result, "PASS");
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  // --- Routing: test-level handlers (PR-A: continue / stop via the sequencer) ---

  it("test-level stop:spec halts the spec's remaining tests (SKIPPED, not executed)", async () => {
    // testA FAILs and routes onFail stop:spec -> testB is recorded SKIPPED with
    // the "a prior test stopped the spec" reason and never runs. The spec is a
    // ROUTED spec (testA has a test-level handler), so it runs in the sequencer.
    // flow != verdict: testA's recorded FAIL keeps the spec FAILed.
    const t = {
      tests: [
        {
          testId: "stopspec-a",
          steps: [{ runShell: "node -e \"process.exit(1)\"" }],
          onFail: [{ stop: "spec" }],
        },
        {
          testId: "stopspec-b",
          steps: [{ runShell: "node -e \"process.exit(0)\"" }],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-routing-test-stopspec.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(t, null, 2));
    const config = { input: tempFilePath, logLevel: "debug" };
    let result;
    try {
      result = await runTests(config);
      const tests = result.specs[0].tests;
      assert.equal(tests.length, 2);
      // testA ran and FAILed.
      assert.equal(tests[0].testId, "stopspec-a");
      assert.equal(tests[0].result, "FAIL");
      // testB was skipped by the spec stop — its context produced no steps.
      assert.equal(tests[1].testId, "stopspec-b");
      assert.equal(tests[1].result, "SKIPPED");
      const bCtx = tests[1].contexts[0];
      assert.match(bCtx.resultDescription, /a prior test stopped the spec/);
      assert.equal(bCtx.steps.length, 0);
      // flow != verdict: the spec is FAIL (testA failed), and the summary counts
      // it once.
      assert.equal(result.specs[0].result, "FAIL");
      assert.equal(result.summary.specs.fail, 1);
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("test-level continue default reproduces today (a FAILing test does NOT stop its siblings)", async () => {
    // testA FAILs but routes onFail continue (so the spec is ROUTED and runs in
    // the sequencer). testB STILL runs and PASSes — proving the FAIL->stop:test
    // default is a no-op at test scope, identical to the non-routed flat pool.
    const t = {
      tests: [
        {
          testId: "cont-a",
          steps: [{ runShell: "node -e \"process.exit(1)\"" }],
          onFail: [{ continue: true }],
        },
        {
          testId: "cont-b",
          steps: [{ runShell: "node -e \"process.exit(0)\"" }],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-routing-test-continue.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(t, null, 2));
    const config = { input: tempFilePath, logLevel: "debug" };
    let result;
    try {
      result = await runTests(config);
      const tests = result.specs[0].tests;
      assert.equal(tests.length, 2);
      assert.equal(tests[0].result, "FAIL");
      // testB ran (one step report) and PASSed — not skipped.
      assert.equal(tests[1].testId, "cont-b");
      assert.equal(tests[1].result, "PASS");
      assert.equal(tests[1].contexts[0].steps.length, 1);
      assert.equal(tests[1].contexts[0].steps[0].result, "PASS");
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("NON-routed spec: a FAILing test still lets siblings run, with NO `visit` field anywhere", async () => {
    // No test-level handlers anywhere -> NON-routed spec -> the unchanged flat
    // pool. testA FAILs, testB still runs (today's behavior). The byte-identical
    // guarantee: no `visit` field is added to any step/context/test report.
    const t = {
      tests: [
        {
          testId: "nonrouted-a",
          steps: [{ runShell: "node -e \"process.exit(1)\"" }],
        },
        {
          testId: "nonrouted-b",
          steps: [{ runShell: "node -e \"process.exit(0)\"" }],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-routing-test-nonrouted.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(t, null, 2));
    const config = { input: tempFilePath, logLevel: "debug" };
    let result;
    try {
      result = await runTests(config);
      const tests = result.specs[0].tests;
      assert.equal(tests.length, 2);
      assert.equal(tests[0].result, "FAIL");
      // testB still ran (a FAIL does not stop a sibling test today).
      assert.equal(tests[1].result, "PASS");
      assert.equal(tests[1].contexts[0].steps[0].result, "PASS");
      // No `visit` field anywhere in the non-routed report (single-visit).
      const json = JSON.stringify(result);
      assert.ok(
        !/"visit"/.test(json),
        "non-routed report must not introduce a `visit` field"
      );
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("spec-guard skip subsumes test routing (onSkip stop does NOT fire)", async () => {
    // A ROUTED spec (testA has onSkip) whose spec-level guard is false. The spec
    // never runs, so test routing must NOT be evaluated: every test is SKIPPED
    // with the SPEC-GUARD reason, not the routing "a prior test stopped" reason.
    const guardSpec = {
      if: "$$platform == nonexistentos", // always false -> spec-guard skip
      tests: [
        {
          testId: "a",
          steps: [{ runShell: "node -e \"process.exit(0)\"" }],
          onSkip: [{ stop: "spec" }],
        },
        { testId: "b", steps: [{ runShell: "node -e \"process.exit(0)\"" }] },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-routing-test-specguard.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(guardSpec, null, 2));
    const config = { input: tempFilePath, logLevel: "debug" };
    let result;
    try {
      result = await runTests(config);
      assert.equal(result.summary.specs.fail, 0);
      const tests = result.specs[0].tests;
      assert.equal(tests.length, 2);
      for (const test of tests) {
        for (const ctx of test.contexts) {
          assert.equal(ctx.result, "SKIPPED");
          // Spec-guard reason, NOT the routing stop reason.
          assert.match(ctx.resultDescription, /spec guard `if` condition not met/);
          assert.doesNotMatch(ctx.resultDescription, /prior test stopped/);
        }
      }
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("test-level stop:run is rejected, so the spec doesn't run (ADR 01168)", async () => {
    // The runner can't stop a whole run, so the schema rejects the request
    // instead of quietly treating it as stop:spec.
    const t = {
      tests: [
        {
          testId: "a",
          steps: [{ runShell: "node -e \"process.exit(1)\"" }],
          onFail: [{ stop: "run" }],
        },
        { testId: "b", steps: [{ runShell: "node -e \"process.exit(0)\"" }] },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-routing-test-stoprun.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(t, null, 2));
    const config = { input: tempFilePath, logLevel: "silent" };
    try {
      // The API rejects an invalid spec (ADR 01199); the CLI exits 2 (test/routing-scope.test.js).
      await assert.rejects(runTests(config), /^Error: Invalid test specifications, so nothing ran:/);
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  // --- Routing: goToTest jumps (PR-B) ---

  it("goToTest forward jump skips an intermediate test", async () => {
    // testA PASSes and routes goToTest "c" -> testB is jumped over (never run),
    // testC runs. Only a and c appear in the report; verdict PASS.
    const t = {
      tests: [
        {
          testId: "a",
          steps: [{ runShell: "node -e \"process.exit(0)\"" }],
          onPass: [{ goToTest: "c" }],
        },
        { testId: "b", steps: [{ runShell: "node -e \"process.exit(1)\"" }] },
        { testId: "c", steps: [{ runShell: "node -e \"process.exit(0)\"" }] },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-routing-gototest-fwd.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(t, null, 2));
    const config = { input: tempFilePath, logLevel: "debug" };
    let result;
    try {
      result = await runTests(config);
      assert.equal(result.summary.specs.fail, 0);
      const tests = result.specs[0].tests;
      assert.equal(tests.length, 2);
      assert.equal(tests[0].testId, "a");
      assert.equal(tests[0].result, "PASS");
      assert.equal(tests[1].testId, "c"); // b was jumped over
      assert.equal(tests[1].result, "PASS");
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("goToTest backward jump re-runs a test (records visit===2; verdict FAIL)", async () => {
    // testB FAILs on its first visit (counter file) and routes goToTest "a";
    // testA re-runs (visit 2), then testB passes on its second visit. flow !=
    // verdict: testB's first FAIL keeps the spec FAIL even though it later passes.
    const counterFile = path
      .join(os.tmpdir(), `dd-gototest-counter-${process.pid}-${Math.floor(performance.now())}.txt`)
      .replace(/\\/g, "/");
    if (fs.existsSync(counterFile)) fs.unlinkSync(counterFile);
    const cmd =
      `node -e "const fs=require('fs');const f='${counterFile}';` +
      `let n=fs.existsSync(f)?Number(fs.readFileSync(f,'utf8')):0;n++;` +
      `fs.writeFileSync(f,String(n));process.exit(n>=2?0:1)"`;
    const t = {
      tests: [
        { testId: "a", steps: [{ runShell: "node -e \"process.exit(0)\"" }] },
        {
          testId: "b",
          steps: [{ runShell: cmd }],
          onFail: [{ goToTest: "a" }],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-routing-gototest-back.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(t, null, 2));
    const config = { input: tempFilePath, logLevel: "debug" };
    let result;
    try {
      result = await runTests(config);
      const tests = result.specs[0].tests;
      const aVisits = tests.filter((t) => t.testId === "a");
      assert.ok(aVisits.length >= 2, "testA ran at least twice");
      assert.equal(aVisits[1].visit, 2);
      // flow != verdict: b's first visit FAILed, so the spec is FAIL.
      assert.equal(result.summary.specs.fail, 1);
    } finally {
      fs.unlinkSync(tempFilePath);
      if (fs.existsSync(counterFile)) fs.unlinkSync(counterFile);
    }
  });

  it("goToTest unknown target -> FAIL marker + verdict FAIL (no hang)", async () => {
    const t = {
      tests: [
        {
          testId: "a",
          steps: [{ runShell: "node -e \"process.exit(0)\"" }],
          onPass: [{ goToTest: "nope" }],
        },
        { testId: "b", steps: [{ runShell: "node -e \"process.exit(0)\"" }] },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-routing-gototest-unknown.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(t, null, 2));
    const config = { input: tempFilePath, logLevel: "debug" };
    let result;
    try {
      result = await runTests(config);
      const tests = result.specs[0].tests;
      // a PASS, then the FAIL marker, then b SKIPPED downstream (stopRest).
      assert.equal(tests.length, 3);
      assert.equal(tests[0].result, "PASS");
      assert.equal(tests[1].result, "FAIL");
      assert.match(tests[1].resultDescription, /does not exist/);
      assert.equal(tests[2].testId, "b");
      assert.equal(tests[2].result, "SKIPPED");
      assert.equal(result.summary.specs.fail, 1);
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("goToTest self-loop is bounded by the visit cap (terminates, verdict FAIL)", async () => {
    // A single test that unconditionally jumps to itself. The per-spec cap
    // (tests.length*100 + 100 = 200 for one test) stops it with a FAIL marker
    // rather than hanging. `wait: 1` keeps it fast (no per-visit process spawn).
    const t = {
      tests: [
        {
          testId: "loop",
          steps: [{ wait: 1 }],
          onPass: [{ goToTest: "loop" }],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-routing-gototest-loop.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(t, null, 2));
    const config = { input: tempFilePath, logLevel: "debug" };
    let result;
    try {
      result = await runTests(config);
      const tests = result.specs[0].tests;
      // 200 loop visits + 1 FAIL marker.
      assert.equal(tests.length, 201);
      assert.equal(tests[200].result, "FAIL");
      assert.match(tests[200].resultDescription, /maximum|loop/);
      assert.equal(result.summary.specs.fail, 1);
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("two distinct tests in a routed spec are NOT stamped as a re-visit", async () => {
    // `visit` is keyed by test INDEX. Two DISTINCT tests must each be visit 1 (no
    // stamp) — only a true goToTest re-run of the same index gets visit>1. The
    // spec is routed (first test has a handler) so it runs in the sequencer.
    const t = {
      tests: [
        {
          testId: "dup",
          steps: [{ runShell: "node -e \"process.exit(0)\"" }],
          onPass: [{ continue: true }],
        },
        { testId: "other", steps: [{ runShell: "node -e \"process.exit(0)\"" }] },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-routing-gototest-dupid.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(t, null, 2));
    const config = { input: tempFilePath, logLevel: "debug" };
    let result;
    try {
      result = await runTests(config);
      assert.equal(result.summary.specs.fail, 0);
      const tests = result.specs[0].tests;
      assert.equal(tests.length, 2);
      // Neither distinct test is stamped with a visit number.
      assert.equal(tests[0].visit, undefined);
      assert.equal(tests[1].visit, undefined);
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("type to a MISSING process surface FAILs and names the process", async () => {
    // No runShell background step started "ghost", so the type step has no
    // process to write to. It must FAIL with a description naming the surface.
    const t = {
      tests: [
        {
          steps: [
            { type: { keys: ["1 + 1", "$ENTER$"], surface: "ghost" } },
          ],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-type-missing-process.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(t, null, 2));
    const config = { input: tempFilePath, logLevel: "debug", ...NO_AUTO_CAPTURE };
    let result;
    try {
      result = await runTests(config);
      assert.equal(result.summary.steps.fail, 1);
      const step = result.specs[0].tests[0].contexts[0].steps[0];
      assert.equal(step.result, "FAIL");
      assert.match(step.resultDescription, /ghost/);
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("type with a stdio waitUntil that can't match within a tiny timeout FAILs via the assertion", async () => {
    // Start node -i, then type expecting output that will never appear within a
    // very small timeout. The stdioMatches assertion must FAIL the step.
    const t = {
      tests: [
        {
          steps: [
            {
              runShell: {
                command: "node -i",
                background: {
                  name: "ttp-fail-repl",
                  waitUntil: { stdio: "/>/" },
                },
                timeout: 15000,
              },
            },
            {
              type: {
                keys: ["1 + 1", "$ENTER$"],
                surface: "ttp-fail-repl",
                waitUntil: { stdio: "/THIS_WILL_NEVER_APPEAR/" },
                timeout: 200,
              },
            },
            { closeSurface: "ttp-fail-repl" },
          ],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-type-stdio-timeout.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(t, null, 2));
    const config = { input: tempFilePath, logLevel: "debug", ...NO_AUTO_CAPTURE };
    let result;
    try {
      result = await runTests(config);
      const steps = result.specs[0].tests[0].contexts[0].steps;
      // Step 0 (start) PASS; step 1 (type) FAIL via stdioMatches assertion.
      assert.equal(steps[0].result, "PASS");
      assert.equal(steps[1].result, "FAIL");
      const implicit = (steps[1].assertions || []).filter(
        (a) => a.source === "implicit"
      );
      assert.ok(
        implicit.some((a) => a.result === "FAIL"),
        "expected an implicit stdioMatches assertion to FAIL"
      );
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("a process-only context on Chrome FAILs on its real assertion without an unnavigated retry", async () => {
    // Chrome parks a session that never ran a goTo on `data:,`. That's the
    // legitimate state of a context with no browser steps, so its FAIL must
    // stand (ADR 01119). Retrying re-ran the background start, which collided
    // with the still-running process and masked the real failure.
    const t = {
      tests: [
        {
          runOn: [
            {
              platforms: ["windows", "mac", "linux"],
              browsers: [{ name: "chrome", headless: true }],
              browserFallback: "off",
            },
          ],
          steps: [
            {
              runShell: {
                command: "node -i",
                background: { name: "ttp-chrome-repl", waitUntil: { stdio: "/>/" } },
                timeout: 15000,
              },
            },
            {
              type: {
                keys: ["1 + 1", "$ENTER$"],
                surface: "ttp-chrome-repl",
                waitUntil: { stdio: "/THIS_WILL_NEVER_APPEAR/" },
                timeout: 200,
              },
            },
            { closeSurface: "ttp-chrome-repl" },
          ],
        },
      ],
    };
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-chrome-no-retry-"));
    const tempFilePath = path.join(tempDir, "spec.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(t, null, 2));
    const config = { input: tempFilePath, logLevel: "debug", ...NO_AUTO_CAPTURE };
    try {
      const result = await runTests(config);
      const ran = result.specs[0].tests[0].contexts.find(
        (c) => c.result !== "SKIPPED"
      );
      assert.ok(ran, "expected the runner's platform context to run");
      assert.equal(ran.retries, undefined, "context must not be retried");
      assert.equal(ran.steps[0].result, "PASS");
      assert.equal(ran.steps[1].result, "FAIL");
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("a tty:true background SKIPs (with a node-pty reason) when node-pty can't be loaded", async function () {
    // Phase 2: when `background.tty` is set but the optional `node-pty` dep can't
    // be resolved or installed, the runShell step must SKIP (graceful
    // degradation) — never FAIL — with a description that names `node-pty`. We
    // simulate absence by (1) moving the installed node-pty aside so it doesn't
    // resolve from the shim, (2) pointing the runtime cache at an empty dir,
    // (3) forcing npm offline, AND (4) pointing the npm cache at an empty dir so
    // the offline JIT install can't pull node-pty from a warm `~/.npm` cache
    // (which it otherwise can on CI after `install all`) — it fails fast instead.
    this.timeout(60000);
    // The PTY backend is the prebuilt-multiarch fork of node-pty; its package
    // dir is named for the fork even though the SKIP reason still says "node-pty".
    const PTY_PKG = "@homebridge/node-pty-prebuilt-multiarch";
    const PTY_DIRNAME = "node-pty-prebuilt-multiarch";
    const require = (await import("node:module")).createRequire(
      import.meta.url
    );
    let ptyDir = null;
    try {
      // <repo>/node_modules/@homebridge/node-pty-prebuilt-multiarch
      ptyDir = path.dirname(path.dirname(require.resolve(PTY_PKG)));
      // Walk up to the package root (the dir literally named for the fork).
      while (
        path.basename(ptyDir) !== PTY_DIRNAME &&
        path.dirname(ptyDir) !== ptyDir
      ) {
        ptyDir = path.dirname(ptyDir);
      }
      if (path.basename(ptyDir) !== PTY_DIRNAME) ptyDir = null;
    } catch {
      ptyDir = null; // not installed here — absence is already real.
    }

    const { runShell } = await import("../dist/core/tests/runShell.js");
    const emptyCache = fs.mkdtempSync(path.join(os.tmpdir(), "dd-nopty-cache-"));
    const emptyNpmCache = fs.mkdtempSync(path.join(os.tmpdir(), "dd-nopty-npm-"));
    const moved = ptyDir ? `${ptyDir}.moved-for-test` : null;
    const prevOffline = process.env.npm_config_offline;
    const prevNpmCache = process.env.npm_config_cache;
    process.env.npm_config_offline = "true";
    process.env.npm_config_cache = emptyNpmCache;
    if (ptyDir) fs.renameSync(ptyDir, moved);
    const reg = new Map();
    try {
      const result = await runShell({
        config: { cacheDir: emptyCache },
        step: {
          runShell: {
            command: "node -i",
            background: { name: "nopty-repl", tty: true },
            timeout: 5000,
          },
        },
        processRegistry: reg,
      });
      // Invariant: a `tty:true` start with node-pty unavailable must NEVER FAIL —
      // it degrades to SKIPPED (named reason). The forcing above usually achieves
      // SKIPPED; if a warm cache still lets it install, PASS is also acceptable
      // (the feature simply works) — the assertion only forbids FAIL.
      assert.ok(
        result.status === "SKIPPED" || result.status === "PASS",
        `expected SKIPPED or PASS, got ${result.status}: ${result.description}`
      );
      if (result.status === "SKIPPED") assert.match(result.description, /node-pty/);
    } finally {
      for (const entry of reg.values()) {
        try {
          await entry?.bg?.kill?.();
        } catch {
          /* best-effort cleanup of a started PTY */
        }
      }
      if (ptyDir) fs.renameSync(moved, ptyDir);
      if (prevOffline === undefined) delete process.env.npm_config_offline;
      else process.env.npm_config_offline = prevOffline;
      if (prevNpmCache === undefined) delete process.env.npm_config_cache;
      else process.env.npm_config_cache = prevNpmCache;
      fs.rmSync(emptyCache, { recursive: true, force: true });
      fs.rmSync(emptyNpmCache, { recursive: true, force: true });
    }
  });

  it("type to an UNOPENED browser surface FAILs pointing at goTo (Phase 4)", async () => {
    // Phase 4 keys browser surfaces on the session registry; only goTo may
    // open one. Pin the context to firefox so `surface: "chrome"` is
    // deterministically unopened, and assert the loud FAIL with the
    // open-it-with-goTo guidance.
    const t = {
      tests: [
        {
          runOn: [
            {
              platforms: ["windows", "mac", "linux"],
              browsers: [{ name: "firefox", headless: true }],
            },
          ],
          steps: [{ type: { keys: ["hello"], surface: "chrome" } }],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-type-chrome-surface.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(t, null, 2));
    const config = { input: tempFilePath, logLevel: "debug", ...NO_AUTO_CAPTURE };
    let result;
    try {
      result = await runTests(config);
      assert.equal(result.summary.steps.fail, 1);
      // runOn lists three platforms, so three contexts exist but only the
      // current runner's platform actually runs; the rest are SKIPPED. Find
      // the failing step across all contexts rather than assuming an index.
      const step = result.specs[0].tests[0].contexts
        .flatMap((c) => c.steps || [])
        .find((s) => s.result === "FAIL");
      assert.ok(step, "expected a failing step");
      assert.match(step.resultDescription, /No browser surface named "chrome"/);
      assert.match(step.resultDescription, /goTo/);
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("a tab selector that matches nothing FAILs naming the selector (Phase 3)", async () => {
    // Acting on a missing tab is a targeting error and must name the selector
    // so the author can see what didn't resolve. (Contrast closeSurface, where
    // a no-match is an idempotent PASS no-op.)
    const t = {
      tests: [
        {
          runOn: [
            {
              platforms: ["windows", "mac", "linux"],
              browsers: [{ name: "firefox", headless: true }],
            },
          ],
          steps: [
            { goTo: "http://localhost:8092" },
            {
              find: {
                elementText: "anything",
                surface: { browser: "firefox", tab: "missing-tab" },
              },
            },
          ],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-find-missing-tab.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(t, null, 2));
    const config = { input: tempFilePath, logLevel: "debug", ...NO_AUTO_CAPTURE };
    let result;
    try {
      result = await runTests(config);
      assert.equal(result.summary.steps.fail, 1);
      // Three platform contexts exist but only the runner's platform runs;
      // locate the failing step across all of them (see the note above).
      const step = result.specs[0].tests[0].contexts
        .flatMap((c) => c.steps || [])
        .find((s) => s.result === "FAIL");
      assert.ok(step, "expected a failing step");
      assert.match(step.resultDescription, /No tab matched/);
      assert.match(step.resultDescription, /missing-tab/);
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });

  it("type to an unopened NAMED browser surface FAILs pointing at goTo (Phase 4)", async () => {
    // Named surfaces resolve against the session registry. A name nothing has
    // opened is a targeting error naming the surface, with the
    // open-it-with-goTo guidance — stable on any engine.
    const t = {
      tests: [
        {
          steps: [
            {
              type: {
                keys: ["hello"],
                surface: { browser: "firefox", name: "secondary" },
              },
            },
          ],
        },
      ],
    };
    const tempFilePath = path.resolve("./test/temp-type-named-surface.json");
    fs.writeFileSync(tempFilePath, JSON.stringify(t, null, 2));
    const config = { input: tempFilePath, logLevel: "debug", ...NO_AUTO_CAPTURE };
    let result;
    try {
      result = await runTests(config);
      assert.equal(result.summary.steps.fail, 1);
      const step = result.specs[0].tests[0].contexts[0].steps[0];
      assert.equal(step.result, "FAIL");
      assert.match(step.resultDescription, /No browser surface named "secondary"/);
      assert.match(step.resultDescription, /goTo/);
    } finally {
      fs.unlinkSync(tempFilePath);
    }
  });
});

// ADR 01178: a browser screenshot blurs the elements that show a secret. Pixels
// are a capture output the fixture gate can't read, so this compares two runs.
describe("Screenshots hide secret values", function () {
  this.timeout(300000);
  const SECRET = "blur-me-secret-4242";
  let dir;
  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-mask-shot-"));
    process.env.DD_SCREEN_SECRET = SECRET;
  });
  after(() => {
    delete process.env.DD_SCREEN_SECRET;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  async function shoot(name, config = {}) {
    const specPath = path.join(dir, `${name}.spec.json`);
    const shot = path.join(dir, `${name}.png`);
    fs.writeFileSync(
      specPath,
      JSON.stringify({
        tests: [
          {
            runOn: [{ browsers: [{ name: "chrome", headless: true }] }],
            steps: [
              { goTo: "http://localhost:8092" },
              {
                runBrowserScript:
                  "document.body.insertAdjacentHTML('beforeend', '<div id=\"secret-box\" style=\"position:fixed;top:0;left:0;width:400px;height:80px;background:#fff;color:#000;font:40px monospace;z-index:9999\">$DD_SCREEN_SECRET</div>'); return true;",
              },
              { screenshot: { path: shot, overwrite: "true" } },
            ],
          },
        ],
      })
    );
    // No automatic recording, so the steps are the ones this test wrote.
    const result = await runTests({
      input: specPath,
      logLevel: "silent",
      telemetry: { send: false },
      autoRecord: false,
      ...config,
    });
    const steps = result.specs[0].tests[0].contexts[0].steps;
    assert.deepEqual(steps.map((s) => s.result), ["PASS", "PASS", "PASS"], JSON.stringify(steps));
    return shot;
  }

  it("differs, inside the element that shows the secret, from a capture with publicVariables [\"*\"]", async function () {
    const masked = await shoot("masked");
    const shown = await shoot("shown", { publicVariables: ["*"] });
    const { PNG } = await loadHeavyDep("pngjs");
    const [a, b] = [masked, shown].map((file) => PNG.sync.read(fs.readFileSync(file)));
    assert.equal(a.width, b.width);
    const differing = (x0, y0, x1, y1) => {
      let count = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * a.width + x) * 4;
          if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2]) count++;
        }
      }
      return count / ((x1 - x0) * (y1 - y0));
    };
    // Inside the 400×80 box at any device pixel ratio, and well below it.
    assert.ok(differing(10, 10, 390, 70) > 0.05, "the secret's box wasn't blurred");
    assert.ok(differing(0, a.height - 100, a.width, a.height) < 0.01, "pixels outside the box changed");
  });
});

// ADR 01275: --shard runs one slice of the filtered main specs.
describe("Sharding a run", function () {
  this.timeout(120000);
  let dir;
  const quiet = { logLevel: "error", telemetry: { send: false }, ...NO_AUTO_CAPTURE };
  const write = (name, spec) => {
    const p = path.join(dir, name);
    fs.writeFileSync(p, JSON.stringify(spec));
    return p;
  };
  const shell = (specId) => ({ specId, tests: [{ testId: `${specId}-test`, steps: [{ runShell: "echo ok" }] }] });
  const mainIds = (result) => result.specs.map((s) => s.specId).filter((id) => !["setup", "teardown"].includes(id));
  // The counts; `specKeys`, `specDigests`, `runKey`, and `configKey` are checked on their own.
  const counts = ({ specKeys, specDigests, runKey, configKey, ...rest }) => rest;
  // `runKey`: the SHA-256 of the sorted `[key, digest]` pairs.
  const hashOf = (keys, digests = []) =>
    crypto
      .createHash("sha256")
      .update(JSON.stringify(keys.map((key, i) => [key, digests[i] ?? ""]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0))))
      .digest("hex");

  beforeEach(function () {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-shard-"));
  });
  afterEach(function () {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("runs beforeAll and afterAll on every shard, and each main spec once", async function () {
    const input = ["a", "b", "c", "d", "e"].map((id) => write(`${id}.spec.json`, shell(id)));
    const beforeAll = [write("setup.json", shell("setup"))];
    const afterAll = [write("teardown.json", shell("teardown"))];
    const seen = [];
    const keys = [];
    const digests = [];
    const runKeys = new Set();
    const configKeys = new Set();
    for (const shard of ["1/2", "2/2"]) {
      const result = await runTests({ ...quiet, input, beforeAll, afterAll, shard });
      keys.push(...result.shard.specKeys);
      digests.push(...result.shard.specDigests);
      runKeys.add(result.shard.runKey);
      configKeys.add(result.shard.configKey);
      const ids = result.specs.map((s) => s.specId);
      assert.equal(ids[0], "setup");
      assert.equal(ids[ids.length - 1], "teardown");
      assert.deepEqual(counts(result.shard), { index: Number(shard[0]), total: 2, specs: mainIds(result).length, runSpecs: 5 });
      seen.push(...mainIds(result));
    }
    assert.deepEqual(seen.sort(), ["a", "b", "c", "d", "e"]);
    // Both shards ran one config, so they share one `configKey` (ADR 01276).
    assert.equal(configKeys.size, 1);
    // Each main spec's key once, and one run identity: the hash of them all.
    const rel = (id) => `${path.relative(process.cwd(), path.join(dir, `${id}.spec.json`)).split(path.sep).join("/")}#${id}`;
    assert.deepEqual([...keys].sort(), ["a", "b", "c", "d", "e"].map(rel).sort());
    assert.deepEqual([...runKeys], [hashOf(keys, digests)]);
  });

  it("applies spec filters before sharding", async function () {
    const input = ["api-1", "api-2", "api-3", "ui-1"].map((id) => write(`${id}.spec.json`, shell(id)));
    const result = await runTests({ ...quiet, input, specFilter: ["^api"], shard: "3/3" });
    assert.deepEqual(counts(result.shard), { index: 3, total: 3, specs: 1, runSpecs: 3 });
    assert.deepEqual(mainIds(result), ["api-3"]);
  });

  it("runs nothing on an empty shard, prints the skip line, and exits 0", async function () {
    const input = [write("a.spec.json", shell("a"))];
    const beforeAll = [write("setup.json", shell("setup"))];
    const lines = [];
    const original = process.stderr.write;
    process.stderr.write = (chunk, ...rest) => {
      lines.push(String(chunk));
      return true;
    };
    let result;
    try {
      result = await runTests({ ...quiet, input, beforeAll, shard: "2/2" });
    } finally {
      process.stderr.write = original;
    }
    assert.deepEqual(result.specs, []);
    assert.deepEqual(counts(result.shard), { index: 2, total: 2, specs: 0, runSpecs: 1 });
    assert.deepEqual(result.shard.specKeys, []);
    const full = await runTests({ ...quiet, input, beforeAll, shard: "1/2" });
    assert.equal(result.shard.runKey, full.shard.runKey);
    assert.ok(
      lines.join("").includes("Skipped: shard `2/2` got no specs, because the run has 1 spec for 2 shards."),
      lines.join("")
    );
    const { runExitCode } = await import("../dist/core/utils.js");
    assert.equal(runExitCode(result, {}), 0);
  });

  it("still exits 2 when the run is empty before sharding", async function () {
    const input = [write("a.spec.json", shell("a"))];
    const result = await runTests({ ...quiet, input, specFilter: ["nothing-matches"], shard: "1/2" });
    const { runExitCode } = await import("../dist/core/utils.js");
    assert.equal(runExitCode(result, {}), 2);
    // Sharded results always carry `shard`, even when filters left nothing.
    assert.deepEqual(counts(result.shard), { index: 1, total: 2, specs: 0, runSpecs: 0 });
    assert.deepEqual(result.shard.specKeys, []);
    assert.equal(result.shard.runKey, hashOf([]));
  });

  it("leaves `shard` out of an unsharded run", async function () {
    const input = [write("a.spec.json", shell("a"))];
    const result = await runTests({ ...quiet, input });
    assert.equal("shard" in result, false);
  });

  it("reports the shard in a dry run's plan", async function () {
    const input = ["a", "b", "c"].map((id) => write(`${id}.spec.json`, shell(id)));
    const plan = await runTests({ ...quiet, input, shard: "1/2", dryRun: true });
    assert.deepEqual(counts(plan.shard), { index: 1, total: 2, specs: 2, runSpecs: 3 });
    assert.deepEqual(plan.specs.map((s) => s.specId), ["a", "c"]);
  });

  // A spec whose runtime needs include the browser packages. Safari has no
  // downloadable assets, so even a preflight that sees it installs nothing.
  const browserSpec = (specId) => ({
    specId,
    tests: [
      {
        testId: `${specId}-test`,
        runOn: [{ platforms: ["mac"], browsers: ["safari"] }],
        steps: [{ goTo: "http://localhost:1" }],
      },
    ],
  });

  it("installs runtime packages only for this shard's specs", async function () {
    const input = [write("a.spec.json", shell("a")), write("b.spec.json", browserSpec("b"))];
    const installs = [];
    const result = await runTests({ ...quiet, input, shard: "1/2" }, { installRuntime: async (packages) => installs.push(packages) });
    assert.deepEqual(mainIds(result), ["a"]);
    assert.deepEqual(installs, []);
  });

  it("installs nothing on an empty shard", async function () {
    const input = [write("b.spec.json", browserSpec("b"))];
    const installs = [];
    const result = await runTests({ ...quiet, input, shard: "2/2" }, { installRuntime: async (packages) => installs.push(packages) });
    assert.deepEqual(counts(result.shard), { index: 2, total: 2, specs: 0, runSpecs: 1 });
    assert.deepEqual(installs, []);
  });

  it("keys two spec files that share a `specId` and a page apart", async function () {
    const page = path.join(dir, "page.md");
    fs.writeFileSync(page, "# Page\n");
    const input = ["one", "two"].map((name) => write(`${name}.spec.json`, { ...shell("same"), contentPath: page }));
    const keys = [];
    for (const shard of ["1/2", "2/2"]) keys.push(...(await runTests({ ...quiet, input, shard, dryRun: true })).shard.specKeys);
    const rel = (name) => `${path.relative(process.cwd(), path.join(dir, name)).split(path.sep).join("/")}#same`;
    assert.deepEqual(keys.sort(), [rel("one.spec.json"), rel("two.spec.json")]);
  });

  it("digests each spec's file the same way every time, and a changed step changes `runKey`", async function () {
    const file = write("a.spec.json", shell("a"));
    const plan = async () => (await runTests({ ...quiet, input: [file], shard: "1/1", dryRun: true })).shard;
    const first = await plan();
    const again = await plan();
    assert.match(first.specDigests[0], /^[0-9a-f]{64}$/);
    assert.deepEqual(again.specDigests, first.specDigests);
    assert.equal(again.runKey, first.runKey);
    // A Windows checkout of the same file has CRLF line endings and the same digest.
    fs.writeFileSync(file, JSON.stringify(shell("a"), null, 2).replace(/\n/g, "\r\n"));
    const crlf = await plan();
    fs.writeFileSync(file, JSON.stringify(shell("a"), null, 2));
    assert.deepEqual((await plan()).specDigests, crlf.specDigests);
    // A changed step keeps the key but changes the digest and the run's identity.
    fs.writeFileSync(file, JSON.stringify({ specId: "a", tests: [{ testId: "a-test", steps: [{ runShell: "echo changed" }] }] }));
    const changed = await plan();
    assert.deepEqual(changed.specKeys, first.specKeys);
    assert.notEqual(changed.runKey, first.runKey);
  });

  it("prints no running line when filters leave only a setup spec", async function () {
    const input = [write("a.spec.json", shell("a"))];
    const beforeAll = [write("setup.json", shell("setup"))];
    const lines = [];
    const original = process.stderr.write;
    process.stderr.write = (chunk, ...rest) => {
      lines.push(String(chunk));
      return true;
    };
    let result;
    try {
      result = await runTests({ ...quiet, logLevel: "info", input, beforeAll, specFilter: ["^setup$"], shard: "1/2" });
    } finally {
      process.stderr.write = original;
    }
    assert.equal(result.shard.runSpecs, 0);
    assert.ok(!lines.join("").includes("Shard `1/2`: running"), lines.join(""));
  });

  it("keeps a setup-only plan's specs in a dry run, as the run would", async function () {
    const input = [write("a.spec.json", shell("a"))];
    const beforeAll = [write("setup.json", shell("setup"))];
    const plan = await runTests({ ...quiet, input, beforeAll, specFilter: ["^setup$"], shard: "1/2", dryRun: true });
    assert.deepEqual(counts(plan.shard), { index: 1, total: 2, specs: 0, runSpecs: 0 });
    assert.deepEqual(plan.specs.map((s) => s.specId), ["setup"]);
  });

  it("keeps remote specs' tie-break when given pre-resolved tests", async function () {
    // A caller that resolves in-process and passes the result keeps the
    // download map, so the tie breaks on the download name, not the copy.
    const config = { ...quiet, shard: "1/2", dryRun: true };
    const resolvedConfig = { ...quiet };
    Object.defineProperty(resolvedConfig, "_remoteFiles", {
      value: new Map([
        [path.resolve("/tmp/x9/a.json"), path.resolve("/dl/1111_a.json")],
        [path.resolve("/tmp/x0/b.json"), path.resolve("/dl/2222_b.json")],
      ]),
    });
    const specs = [
      { specId: "same", contentPath: "/tmp/x9/a.json", tests: [{ testId: "a", contexts: [] }] },
      { specId: "same", contentPath: "/tmp/x0/b.json", tests: [{ testId: "b", contexts: [] }] },
    ];
    const plan = await runTests(config, { resolvedTests: { config: resolvedConfig, specs } });
    assert.deepEqual(plan.specs.map((s) => s.tests[0].testId), ["a"]);
  });

  it("refuses a `shard` index above its total", async function () {
    const input = [write("a.spec.json", shell("a"))];
    await assert.rejects(runTests({ ...quiet, input, shard: "5/4" }), {
      message: "Couldn't start the run: `shard` index 5 is above its total, 4. Set `shard` to a value from `1/4` to `4/4`.",
    });
  });
});

// Semantic match on runShell.stdio (ADR 01312), against the test server's
// System One endpoint (POST /v1/systemone on 8092; its rule is in
// test/server/index.js). Fixtures resolve PASS or SKIPPED only, so the FAIL
// and WARNING verdicts, and the skipped check record, are asserted here.
describe("runShell stdio semanticMatch (ADR 01312)", function () {
  this.timeout(120000);
  // The library goes into a cache of these tests' own, installed once. A
  // machine that can't install it (offline) skips the block, as the fixtures do.
  let cacheDir;
  before(async function () {
    this.timeout(600000);
    cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), "semantic-match-cache-"));
    const { importInference, InferenceUnusableError } = await import("../dist/core/inferenceLibrary.js");
    try {
      await importInference({ cacheDir }, (lib) => (typeof lib?.DEFAULT_DECISION_MODEL === "string" ? undefined : "it's older than 0.8.0"));
    } catch (error) {
      // An installed copy that can't serve is a bad pin: fail, don't hide it.
      if (error instanceof InferenceUnusableError) throw error;
      this.skip(); // @hawkeyexl/inference couldn't be installed, so no semantic check can run here.
    }
  });
  after(function () {
    if (cacheDir) fs.rmSync(cacheDir, { recursive: true, force: true });
  });
  const server = (baseUrl) => ({
    integrations: { inference: [{ name: "test-server", provider: "decision", baseUrl, models: { decision: "nemotron-3.5-decision-8b" } }] },
  });
  const runStep = (runShell, config) => runAction({ runShell }, config);
  const runAction = async (action, config = server("http://localhost:8092")) => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "semantic-match-"));
    const input = path.join(tempDir, "semantic.spec.json");
    fs.writeFileSync(input, JSON.stringify({ tests: [{ steps: [action] }] }, null, 2));
    try {
      const result = await runTests({ ...config, cacheDir, input, logLevel: "error", ...NO_AUTO_CAPTURE });
      return result.specs[0].tests[0].contexts[0].steps[0];
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  };
  const stdio = { semanticMatch: "Says hello." };

  it("entailment passes, with the verdict in outputs", async () => {
    const step = await runStep({ command: "echo 'It says hello.'", stdio });
    assert.equal(step.result, "PASS", step.resultDescription);
    assert.equal(step.resultDescription, "Returned exit code 0. stdout entails `semanticMatch` (entailment 0.96).");
    assert.equal(step.outputs.stdioMatches, true);
    assert.deepEqual(
      { ...step.outputs.semanticMatch, durationMs: undefined },
      {
        verdict: "entailment",
        stream: "stdout",
        probabilities: { entailment: 0.96, neutral: 0.03, contradiction: 0.01 },
        provider: "decision",
        model: "nemotron-3.5-decision-8b",
        durationMs: undefined,
        integration: "test-server",
      }
    );
    assert.equal(typeof step.outputs.semanticMatch.durationMs, "number");
  });

  it("contradiction fails the step", async () => {
    const step = await runStep({ command: "echo 'NOT: Says hello.'", stdio });
    assert.equal(step.result, "FAIL");
    assert.equal(
      step.resultDescription,
      "Returned exit code 0. Couldn't match `semanticMatch`: stdout says the opposite (contradiction 0.94)."
    );
    assert.equal(step.outputs.stdioMatches, false);
    assert.equal(step.outputs.semanticMatch.verdict, "contradiction");
  });

  it("neutral fails the step", async () => {
    const step = await runStep({ command: "echo 'Goodbye.'", stdio });
    assert.equal(step.result, "FAIL");
    assert.equal(
      step.resultDescription,
      "Returned exit code 0. Couldn't match `semanticMatch`: neither stdout nor stderr says it (neutral 0.91)."
    );
    assert.equal(step.outputs.semanticMatch.verdict, "neutral");
  });

  it("an unsure verdict is a warning", async () => {
    const step = await runStep({ command: "echo 'UNSURE'", stdio });
    assert.equal(step.result, "WARNING");
    assert.equal(
      step.resultDescription,
      "Returned exit code 0. Couldn't tell whether stdout entails `semanticMatch`: no verdict reached 0.8 (entailment 0.50)."
    );
    assert.equal(step.outputs.stdioMatches, false);
    assert.equal(step.outputs.semanticMatch.verdict, "unsure");
    const check = step.assertions.find((a) => a.statement === "$$outputs.stdioMatches == true");
    assert.equal(check.result, "WARNING");
  });

  it("a server that doesn't answer skips the check, and the step passes on its exit code", async () => {
    const step = await runStep({ command: "echo 'It says hello.'", stdio }, server("http://localhost:9"));
    assert.equal(step.result, "PASS", step.resultDescription);
    assert.equal(
      step.resultDescription,
      "Returned exit code 0. Skipped: couldn't run the decision model, because the decision server at `http://localhost:9/` didn't answer."
    );
    assert.deepEqual(step.outputs.semanticMatch, { skipped: "the decision server at `http://localhost:9/` didn't answer", integration: "test-server" });
    assert.equal(step.outputs.stdioMatches, false);
    const check = step.assertions.find((a) => a.statement === "$$outputs.stdioMatches == true");
    assert.equal(check.result, "SKIPPED");
    assert.equal(check.unavailable, true);
  });

  it("a model the server doesn't serve fails the check, naming the cause", async () => {
    const config = server("http://localhost:8092");
    config.integrations.inference[0].models.decision = "no-such-model";
    const step = await runStep({ command: "echo 'It says hello.'", stdio }, config);
    assert.equal(step.result, "FAIL");
    assert.equal(
      step.resultDescription,
      "Returned exit code 0. Couldn't match `semanticMatch`: the decision server at `http://localhost:8092/` doesn't serve the model, or isn't a decision server."
    );
    assert.deepEqual(step.outputs.semanticMatch, {
      failed: "the decision server at `http://localhost:8092/` doesn't serve the model, or isn't a decision server",
      integration: "test-server",
    });
    const check = step.assertions.find((a) => a.statement === "$$outputs.stdioMatches == true");
    assert.equal(check.result, "FAIL");
  });

  it("a failing exit code still fails, and the semantic check is skipped after it", async () => {
    const step = await runStep({ command: "echo 'It says hello.'; exit 3", stdio });
    assert.equal(step.result, "FAIL");
    const check = step.assertions.find((a) => a.statement === "$$outputs.stdioMatches == true");
    assert.equal(check.result, "SKIPPED");
  });

  // httpRequest response.semanticMatch (ADR 01313): the echo API returns the
  // request body, so each test sends the text it wants judged.
  const ask = (answer, semanticMatch) => ({
    httpRequest: {
      url: "http://localhost:8092/api/ask",
      method: "post",
      request: { body: { answer } },
      response: { semanticMatch },
    },
  });
  const semanticCheck = (step) => step.assertions.find((a) => a.statement === "$$outputs.semanticMatches == true");

  it("httpRequest: a contradicted field fails the step", async () => {
    const step = await runAction(ask("NOT: Says hello.", { answer: "Says hello." }));
    assert.equal(step.result, "FAIL");
    assert.equal(
      step.resultDescription,
      "Returned 200. Couldn't match `semanticMatch` for `answer`: it says the opposite (contradiction 0.94)."
    );
    assert.equal(semanticCheck(step).result, "FAIL");
    assert.equal(step.outputs.semanticMatches, false);
    assert.equal(step.outputs.semanticMatch.answer.verdict, "contradiction");
  });

  it("httpRequest: a missing field fails the step", async () => {
    const step = await runAction(ask("It says hello.", { "sources[0].title": "Says hello." }));
    assert.equal(step.result, "FAIL");
    assert.equal(
      step.resultDescription,
      "Returned 200. Couldn't match `semanticMatch` for `sources[0].title`: the response has no `sources[0].title`."
    );
  });

  it("httpRequest: an unsure body is a warning", async () => {
    const step = await runAction(ask("UNSURE", "Says hello."));
    assert.equal(step.result, "WARNING");
    assert.equal(
      step.resultDescription,
      "Returned 200. Couldn't tell whether the response body entails `semanticMatch`: no verdict reached 0.8 (entailment 0.50)."
    );
    assert.equal(semanticCheck(step).result, "WARNING");
    assert.equal(step.outputs.semanticMatch.stream, "body");
  });

  // elementText.semanticMatch (ADR 01314): with no model, the preflight skips
  // the whole test before it starts, so no step fails for the wrong reason.
  it("elementText: a test whose model can't run is SKIPPED in every context, before any step", async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "semantic-element-"));
    const input = path.join(tempDir, "semantic.spec.json");
    const steps = [{ runShell: "echo before" }, { find: { selector: ".reply", elementText: { semanticMatch: "Says hello." } } }];
    fs.writeFileSync(input, JSON.stringify({ tests: [{ testId: "chat-reply", steps }] }, null, 2));
    try {
      const result = await runTests({ ...server("http://localhost:9"), cacheDir, input, logLevel: "error", ...NO_AUTO_CAPTURE });
      const contexts = result.specs[0].tests[0].contexts;
      assert.ok(contexts.length > 0);
      for (const context of contexts) {
        assert.equal(context.result, "SKIPPED");
        assert.equal(
          context.resultDescription,
          "Skipped: test `chat-reply` locates an element by `elementText.semanticMatch`, and Doc Detective couldn't run the decision model, because the decision server at `http://localhost:9/` didn't answer."
        );
        assert.deepEqual(context.steps, []);
      }
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  // The probe runs when the test starts, after `beforeAll`, so a decision server
  // that `beforeAll` starts is up for it. Flat and routed specs alike.
  for (const routed of [false, true]) {
    it(`elementText: a decision server that beforeAll starts is up for the probe${routed ? " (routed spec)" : ""}`, async () => {
      const http = await import("node:http");
      const listen = (srv, port = 0) => new Promise((resolve) => srv.listen(port, "127.0.0.1", () => resolve(srv.address().port)));
      // The decision server forwards to the test server's /v1/systemone, but
      // listens only once beforeAll asks the control server to start it.
      const decision = http.createServer(async (req, res) => {
        let body = "";
        for await (const chunk of req) body += chunk;
        const answer = await fetch("http://localhost:8092/v1/systemone", { method: "POST", headers: { "content-type": "application/json" }, body });
        res.writeHead(answer.status, { "content-type": "application/json" }).end(await answer.text());
      });
      const decisionPort = await listen(decision);
      await new Promise((resolve) => decision.close(resolve));
      const control = http.createServer(async (req, res) => {
        await listen(decision, decisionPort);
        res.writeHead(200, { "content-type": "application/json" }).end("{}");
      });
      const controlPort = await listen(control);
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "semantic-element-"));
      const setup = path.join(tempDir, "setup.spec.json");
      const input = path.join(tempDir, "semantic.spec.json");
      fs.writeFileSync(setup, JSON.stringify({ tests: [{ testId: "start-server", steps: [{ httpRequest: { url: `http://127.0.0.1:${controlPort}/start`, method: "post" } }] }] }));
      const steps = [
        { goTo: "http://localhost:8092/chat-replies.html" },
        { find: { selector: ".reply", elementText: { semanticMatch: "Says hello." } } },
      ];
      const test = { testId: "chat-reply", steps, ...(routed && { onPass: [{ continue: true }] }) };
      fs.writeFileSync(input, JSON.stringify({ tests: [test] }));
      try {
        const result = await runTests({ ...server(`http://127.0.0.1:${decisionPort}`), cacheDir, input, beforeAll: [setup], logLevel: "error", ...NO_AUTO_CAPTURE });
        const main = result.specs.find((s) => s.tests[0].testId === "chat-reply");
        const [context] = main.tests[0].contexts;
        assert.notEqual(context.result, "SKIPPED", context.resultDescription);
        assert.equal(context.result, "PASS", JSON.stringify(context.steps.map((s) => s.resultDescription)));
      } finally {
        decision.close();
        control.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });
  }

  it("elementText: an elementText key inside an httpRequest body isn't a locator, so the preflight doesn't skip", async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "semantic-element-"));
    const input = path.join(tempDir, "semantic.spec.json");
    const data = { elementText: { semanticMatch: "Says hello." } };
    const steps = [
      { httpRequest: { url: "http://localhost:8092/api/echo", method: "post", request: { body: data }, response: { body: data } } },
    ];
    fs.writeFileSync(input, JSON.stringify({ tests: [{ testId: "api-body", steps }] }, null, 2));
    try {
      const result = await runTests({ ...server("http://localhost:9"), cacheDir, input, logLevel: "error", ...NO_AUTO_CAPTURE });
      const [context] = result.specs[0].tests[0].contexts;
      assert.notEqual(context.result, "SKIPPED", context.resultDescription);
      assert.equal(context.steps.length, 1);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
