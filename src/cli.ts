import { runTests, awaitTelemetryFlush } from "./core/index.js";
import { runExitCode, localUrlPolicy } from "./core/utils.js";
import { CommanderError } from "commander";
import {
  setConfig,
  outputResults,
  setMeta,
  getVersionData,
  log,
  logLevelEnabled,
  getResolvedTestsFromEnv,
  reportResults,
  loadProjectEnv,
  readStdinInputs,
  writeResultsFile,
  discoverConfigPath,
  isDebugRequested,
} from "./utils.js";
import { buildProgram } from "./cliProgram.js";
import { maybeShowHint } from "./hints/index.js";
import { applyColorFlags, applyInputFlag, diag, reportCrash, showRunProgress, verdictLine } from "./cliOutput.js";
import { runProgress } from "./core/progress.js";
import { setRunCacheDir } from "./runtime/cacheDir.js";
import type { Logger } from "./runtime/loader.js";
import { updateCheckAllowed } from "./envFlag.js";
import { argv as processArgv } from "node:process";
import { ownVersion } from "./runtime/heavyDeps.js";

// Run
main(processArgv).catch((err) => {
  // Catches anything main() rethrows, so the process exits non-zero.
  // c8 ignore: the `?? err` / `|| err` fallback branches (err nullish, or a
  // non-Error thrown value without a `.message`) are structurally dead under
  // every current throw site — setConfig() always rejects with a real Error —
  // so `err` here is always a real Error with a non-empty `.message`. Defensive
  // fallback for future throw sites, not reachable today.
  // A mistake in a command gets its message. A bug gets a bug report. Reaching
  // here with one of these types means a defect in Doc Detective, not bad input.
  if (err instanceof TypeError || err instanceof ReferenceError || err instanceof RangeError) {
    reportCrash(err, { version: ownVersion() });
  } else {
    diag(`Error: ${err?.message || err}`);
  }
  process.exit(2);
});

async function main(argv: string[]) {
  applyColorFlags(argv);
  setMeta();
  // Conflicting local-URL switches are a usage error for every command
  // (ADR 01162). The library throws; the CLI reports it and exits 2. Help
  // and version still answer, since people reach for them to diagnose it.
  const args = argv.slice(2);
  const wantsHelpOrVersion =
    args[0] === "help" || args.some((arg) => ["--help", "-h", "--version"].includes(arg));
  try {
    if (!wantsHelpOrVersion) localUrlPolicy();
  } catch (error: any) {
    log(error.message, "error");
    process.exitCode = 2;
    return;
  }
  try {
    await buildProgram({ runTests: runTestsHandler }).parseAsync(applyInputFlag(argv));
  } catch (err) {
    // exitOverride makes commander throw on every terminating condition,
    // including --help and --version. Commander has already written any message.
    // process.exitCode, not process.exit(), so queued stderr writes still flush.
    if (err instanceof CommanderError) {
      // Commander exits 1 on usage errors. The contract's usage code is 2.
      process.exitCode = err.exitCode === 0 ? 0 : 2;
      return;
    }
    throw err;
  }
}

// Legacy "run tests" flow — unchanged behavior when no subcommand is given.
// The first skip's explanation, looking at the most specific level first.
function firstSkipReason(results: any): string | undefined {
  for (const spec of results?.specs ?? []) {
    for (const test of spec.tests ?? []) {
      for (const context of test.contexts ?? []) {
        const skippedStep = (context.steps ?? []).find((step: any) => step.result === "SKIPPED");
        const reason = skippedStep?.resultDescription ?? context.resultDescription;
        if (reason) return reason;
      }
      if (test.resultDescription) return test.resultDescription;
    }
    if (spec.resultDescription) return spec.resultDescription;
  }
  return undefined;
}

async function runTestsHandler(args: any) {
  await loadProjectEnv(args);
  await readStdinInputs(args);

  // Set config
  // An invalid config carries AJV's raw errors as its cause. With -d, they go
  // out at debug level before the summary the top-level catch prints.
  const debugConfigErrors = (error: any) => {
    if (error?.cause && (args.debug || args.logLevel === "debug" || isDebugRequested())) {
      log(`CLI:CONFIG ERRORS: ${String(error.cause).trim()}`, "debug", { logLevel: "debug" });
    }
    throw error;
  };
  const config: any = await setConfig({ configPath: discoverConfigPath(args), args: args }).catch(debugConfigErrors);
  // One cache for every runtime lookup in this run, now that the flag, the
  // environment, and the config files have had their say. Held in process,
  // so steps' child processes don't inherit it.
  setRunCacheDir(config.cacheDir);

  // Guard the pretty-print dumps behind a cheap level check so the (large)
  // JSON.stringify only runs when the debug message would actually print.
  if (logLevelEnabled("debug", config)) {
    log(
      `CLI:VERSION INFO:\n${JSON.stringify(getVersionData(), null, 2)}`,
      "debug",
      config
    );
    log(`CLI:CONFIG:\n${JSON.stringify(config, null, 2)}`, "debug", config);
  }

  // Self-update on startup. Honors config.autoUpdate (schema default true),
  // which DOC_DETECTIVE_SKIP_AUTO_UPDATE=1 turns off in setConfig (Docker
  // images set it), process.env.CI (CI environments should pin their version
  // explicitly — surprise updates in CI are bad), and the internal re-exec
  // marker, which no flag overrides, so an updated child never loops.
  //
  // The registry check (`checkForUpdate`, up to a 3s round-trip) is STARTED
  // here but not awaited: it runs concurrently with input detection /
  // resolution (which execute no tests) so its latency is hidden behind work
  // that has to happen anyway. `updateJoin` is handed to runTests, which awaits
  // it AFTER resolution but BEFORE the first test (or any dry-run output) — so
  // `selfUpdate` still re-execs the process before the run, preserving the
  // "update before the run" guarantee (ADR 01063). Only the deferred decision
  // (re-exec on a newer version) is joined; the check itself already overlapped.
  //
  // The `if` condition is exercised offline (every combination of the three
  // guards short-circuiting false — see the "cli.ts — runTestsHandler branches"
  // describe in test/cli-index-adapters-coverage.test.js). Only the block BODY
  // needs a real network/exec dependency: `checkForUpdate` hits a real npm
  // registry and `selfUpdate` re-execs the process via `process.exit` on a
  // newer version. Neither has an injectable seam at this call site (the seam
  // is one level down, in runtime/selfUpdate.ts's own exported functions, which
  // are network/exec bound themselves). See runtime/selfUpdate.ts for that
  // module's own (separately covered) tests. The join-inside-runTests seam is
  // covered directly in test/cli-index-adapters-coverage.test.js.
  let updateJoin: (() => Promise<void>) | undefined;
  if (updateCheckAllowed(config)) {
    /* c8 ignore start - self-update: real registry HTTP + real process re-exec via process.exit; no injectable seam at this call site (see comment above) */
    // Route the self-update module's logs through the CLI's existing log()
    // helper so config.logLevel is respected.
    // Typed as the runtime's Logger: its LogLevel has no "warn", which log() would drop.
    const cliLogger: Logger = (msg, level = "info") => log(msg, level, config);
    const currentVersion = ownVersion();
    // Kick off the registry check now, concurrently with the detection /
    // resolution work that runTests is about to do. Self-contained error
    // handling so a rejected promise never becomes an unhandled rejection.
    const updateCheck = (async () => {
      try {
        const { checkForUpdate } = await import("./runtime/selfUpdate.js");
        return await checkForUpdate(currentVersion, { logger: cliLogger });
      } catch (err) {
        log(`Self-update check skipped: ${String(err)}`, "debug", config);
        return { latest: null as string | null, newer: false };
      }
    })();
    // Deferred join: awaited by runTests once resolution is done and before the
    // first test. On a newer version, selfUpdate re-execs (process.exit) here.
    updateJoin = async () => {
      try {
        const { latest, newer } = await updateCheck;
        if (newer && latest) {
          const { detectInstallMode, selfUpdate } = await import(
            "./runtime/selfUpdate.js"
          );
          await selfUpdate(latest, detectInstallMode(), { logger: cliLogger });
        }
      } catch (err) {
        log(`Self-update check skipped: ${String(err)}`, "debug", config);
      }
    };
    /* c8 ignore stop */
  }

  // Check for DOC_DETECTIVE_API environment variable
  const api = await getResolvedTestsFromEnv(config);
  const resolvedTests = api?.resolvedTests || null;
  const apiConfig = api?.apiConfig || null;

  // Run tests
  // Progress is for people, so it follows the same switch as other info output.
  const stopProgress = logLevelEnabled("info", config)
    ? await showRunProgress(runProgress)
    : () => {};
  const results = await (resolvedTests
    ? runTests(config, { resolvedTests, updateJoin })
    : runTests(config, { updateJoin })
  )
    .catch(debugConfigErrors)
    .finally(stopProgress);

  // A dry run prints the resolved test plan here; runTests() only returns it.
  // Skip both reporters (which assume executed-result shape) and the
  // orchestration-API report-back path. `--output` gets the plan too.
  if (config.dryRun) {
    writeResultsFile(config.output, results);
    // An empty shard of a non-empty run still has a plan: its `shard` object.
    if (results?.specs?.length > 0 || results?.shard?.runSpecs > 0) {
      console.log(JSON.stringify(results, null, 2));
    } else if (config.exitOnFail !== false) {
      // Dry runs silence logs to keep stdout clean, so say why there's no plan.
      console.error("No tests found, so there's no test plan to print.");
      process.exitCode = 2;
    }
    return;
  }

  // c8 ignore justification for the `apiConfig` branch body below: reachable
  // in principle (apiConfig comes back truthy once getResolvedTestsFromEnv's
  // own real HTTP GET succeeds — already exercised offline via a local
  // server in test/utils-coverage.test.js), but exercising THIS line
  // end-to-end needs a full runTests() pass over a pre-resolved, API-sourced
  // context, and that path currently throws inside the runner on a
  // pre-existing, unrelated defect (context normalization assumes a field
  // only locally-resolved contexts carry) — see the follow-up task spawned
  // for that bug. Fixing it is a behavior change out of scope for this
  // comment-only coverage pass; reportResults' own POST logic is
  // unit-tested directly against a local server in test/utils-coverage.test.js.
  if (apiConfig) {
    /* c8 ignore start - orchestration-API report-back: blocked on an unrelated pre-existing runner defect (see comment above) */
    await reportResults({ apiConfig, results });
    /* c8 ignore stop */
  } else {
    // Output results — config.reporters (populated from args.reporters by
    // setConfig) is the source of truth for which reporters run.
    await outputResults(config, config.outputDir, results, { command: "runTests" });
    writeResultsFile(config.output, results);
    // Optionally print one contextual hint after the reporters finish.
    // Wrapped in its own try/catch internally — never throws.
    await maybeShowHint(config, results);
  }

  // Last on stdout, so it's what a person reads first. Modes that make stdout
  // machine-readable, and -l silent, leave it out.
  if (!config._stdoutReporters?.length && config.logLevel !== "silent") {
    console.log(verdictLine(results));
  }

  // A bare command in the wrong folder is the likeliest first-run mistake.
  const testCounts: number[] = Object.values(results?.summary?.tests ?? {});
  const nothingRan = testCounts.every((count) => count === 0);
  if (nothingRan && !results?.shard && !args.input && !args.inputs?.length && logLevelEnabled("info", config)) {
    diag("No tests found here. Point at your docs with `doc-detective -i <path>`, or see `doc-detective --help`.");
  }

  // Results are written before the exit code is set (ADR 01146). The guard
  // preserves any non-zero code an earlier stage already set.
  if (!process.exitCode) {
    process.exitCode = runExitCode(results, config);
    // failOn: new passed a run that has failures; say why (ADR 01245).
    const existing = results?.comparison?.summary?.existing;
    if (
      process.exitCode === 0 &&
      config.failOn === "new" &&
      config.exitOnFail !== false &&
      results?.summary?.specs?.fail > 0 &&
      logLevelEnabled("info", config)
    ) {
      const failures = existing === 1 ? "1 failure was" : `${existing} failures were`;
      diag(`No new failures: ${failures} already failing, so the run exits 0 (\`failOn: new\`).`);
    }
    // A bare exit 2 after a clean-looking summary would be a mystery. This is
    // an error, so it survives -q, though not -l silent.
    if (process.exitCode === 2 && results?.summary?.specs?.skipped > 0 && logLevelEnabled("error", config)) {
      const reason = firstSkipReason(results);
      diag(
        `Nothing was tested: every test was skipped.${reason ? ` First reason: ${reason.replace(/^Skipped: /, "")}` : ""} Run where these tests apply, or pass --no-exit-on-fail.`
      );
    }
  }

  // Join the telemetry flush started inside runTests. Awaited only NOW — after
  // reporters + hint — so the PostHog round-trip overlaps that I/O instead of
  // hanging off the tail of the process. Bounded + non-throwing; a no-op when
  // telemetry is disabled or already flushed.
  await awaitTelemetryFlush();
}
