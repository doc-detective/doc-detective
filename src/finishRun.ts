// What every finished run does with its results: reporters, the results file,
// a hint, the verdict line, and the exit code (ADR 01146). Shared by a run and
// by `merge`, which finishes a shard set's results the same way (ADR 01276).
import { runExitCode } from "./core/utils.js";
import { outputResults, logLevelEnabled } from "./utils.js";
import { maybeShowHint } from "./hints/index.js";
import { diag, verdictLine } from "./cliOutput.js";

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

// Reporters, the `output` results file, and one optional hint.
export async function publishResults(config: any, results: any, command: string) {
  // config.reporters (populated from args.reporters by setConfig) is the
  // source of truth for which reporters run.
  // outputResults writes the `output` file too, before `--json` prints (ADR 01307).
  await outputResults(config, config.outputDir, results, { command });
  // Wrapped in its own try/catch internally — never throws.
  await maybeShowHint(config, results);
}

// The verdict line and the exit code. `noInputHint` adds the first-run nudge
// when nothing ran and the user named no inputs.
export function finishRun(config: any, results: any, { noInputHint = false }: { noInputHint?: boolean } = {}) {
  // Last on stdout, so it's what a person reads first. Modes that make stdout
  // machine-readable, and -l silent, leave it out.
  if (!config._stdoutReporters?.length && config.logLevel !== "silent") {
    console.log(verdictLine(results));
  }

  // A bare command in the wrong folder is the likeliest first-run mistake.
  const testCounts: number[] = Object.values(results?.summary?.tests ?? {});
  const nothingRan = testCounts.every((count) => count === 0);
  if (nothingRan && noInputHint && logLevelEnabled("info", config)) {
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
        `Couldn't test anything: every test was skipped.${reason ? ` First reason: ${reason.replace(/^Skipped: /, "")}` : ""} Run where these tests apply, or pass \`--no-exit-on-fail\`.`
      );
    }
  }
}
