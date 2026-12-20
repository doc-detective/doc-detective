import { validate } from "../../common/src/validate.js";
import {
  spawnCommand,
  log,
  calculateFractionalDifference,
  resolveShellName,
  resolveShellExecutable,
  invalidStepMessage,
} from "../utils.js";
import { startBackgroundProcessSurface } from "./processSurface.js";
import { resolveLiveShell, runInLiveShell } from "./liveShell.js";
import {
  buildConditionContext,
  evaluateImplicitAssertions,
} from "../routing.js";
import type { ImplicitAssertionSpec } from "../routing.js";
import { maskString } from "../masking.js";
import { getHost, type SemanticMatchResult } from "../portable/host.js";
import { THRESHOLD } from "../semanticMatch.js";
import fs from "node:fs";
import path from "node:path";

// Starts the description of a command that ran past its timeout.
const TIMED_OUT = "Command timed out";

export { runShell, TIMED_OUT };

// Run a shell command. When `step.runShell.background` is set (an object with a
// `name` and optional `waitUntil`), the command is started as a long-running
// process registered in `processRegistry` and the step returns as soon as
// `waitUntil` is satisfied; the process is torn down later by a closeSurface step
// or the run-end sweep.
async function runShell({
  config,
  step,
  driver,
  processRegistry,
  env,
  liveScript,
}: {
  config: any;
  step: any;
  driver?: any;
  processRegistry?: Map<string, any>;
  // Internal, not in the schema: variables for the command, merged over
  // process.env, with PATH entries put first (a toolchain's, ADR 01260).
  env?: Record<string, string>;
  // Internal: with `surface`, a script the live shell runs in its own scope
  // with these args, instead of `command` (runCode's bash and powershell
  // code, ADR 01265).
  liveScript?: { script: string; args: string[]; extension: string };
}) {
  // Promisify and execute command
  const result: any = {
    status: "PASS",
    description: "Executed command.",
    outputs: {
      exitCode: "",
      stdio: {
        stdout: "",
        stderr: "",
      },
    },
  };

  // Validate step object
  const isValidStep = validate({ schemaKey: "step_v3", object: step });
  if (!isValidStep.valid) {
    result.status = "FAIL";
    result.description = invalidStepMessage(step);
    return result;
  }
  // The effective step: shorthand expanded and defaults filled (ADR 01167).
  step = isValidStep.object;

  // A live shell surface (ADR 01265): the command runs in that shell, and the
  // assertions below check its result as they do a one-shot command's.
  let endedNote = "";
  if (step.runShell.surface !== undefined) {
    const live = resolveLiveShell({
      surface: step.runShell.surface,
      processRegistry,
      isOtherSurface: (name) => Boolean(driver?.state?.sessionRegistry?.sessions?.has(name)),
    });
    if (!live.ok) {
      result.status = "FAIL";
      result.description = live.message;
      return result;
    }
    const ran = await runInLiveShell({
      entry: live.entry,
      kind: live.kind,
      script: liveScript?.script ?? [step.runShell.command, ...step.runShell.args].join(" "),
      args: liveScript?.args,
      extension: liveScript?.extension,
      workingDirectory: step.runShell.workingDirectory,
      timeoutMs: step.runShell.timeout,
      env,
    });
    if (ran.notRunning) {
      if (processRegistry?.get(live.name) === live.entry) processRegistry?.delete(live.name);
      result.status = "FAIL";
      result.description = `Couldn't run the command in \`${live.name}\`, because the shell had exited. Start it again with \`startSurface\` or a \`background\` step.`;
      return result;
    }
    if (ran.message) {
      result.status = "FAIL";
      result.description = `Couldn't run the command in \`${live.name}\`, because ${ran.message}`;
      return result;
    }
    result.outputs.stdio.stdout = ran.stdout.replace(/\r?\n$/, "");
    result.outputs.stdio.stderr = ran.stderr.replace(/\r?\n$/, "");
    result.outputs.exitCode = ran.exitCode;
    // Only the entry this step ran in: a concurrent step may have started a
    // new process under the same name since.
    if ((ran.timedOut || ran.ended) && processRegistry?.get(live.name) === live.entry) processRegistry?.delete(live.name);
    if (ran.timedOut) {
      result.status = "FAIL";
      result.description = `${TIMED_OUT} after ${step.runShell.timeout} milliseconds. Stopped \`${live.name}\`, because the command was still running.`;
      return result;
    }
    if (ran.ended) endedNote = ` The command ended \`${live.name}\`.`;
    return await assertResult({ config, step, result, endedNote });
  }

  // Resolve which shell runs the command: step `shell` > config `shell` >
  // `bash`. Resolution can fail — Windows-only shells off Windows, or Git
  // Bash that can't be provisioned on Windows — and that's a FAILed step
  // with the resolver's actionable message, not a throw.
  const shellName = resolveShellName({ config, step });
  let shellExecutable: string;
  try {
    shellExecutable = await resolveShellExecutable(shellName, {
      cacheDir: config?.cacheDir,
    });
  } catch (error: any) {
    result.status = "FAIL";
    result.description = error.message;
    return result;
  }
  log(config, "debug", `runShell shell: ${shellName} (${shellExecutable})`);

  // Background mode: start the process, register it, wait until ready, and
  // return immediately. `exitCodes`, `stdio`, and output saving don't apply.
  // `background` is an object holding `name` and (optional) `waitUntil`; its
  // presence signals background mode.
  if (step.runShell.background) {
    // Delegate to the shared launcher (multi-surface Phase 6) — the same
    // code path startSurface's process descriptor uses, so the two ways to
    // start a background process can't drift.
    const background = step.runShell.background;
    const launched = await startBackgroundProcessSurface({
      config,
      descriptor: {
        command: step.runShell.command,
        name: background.name,
        args: step.runShell.args,
        workingDirectory: step.runShell.workingDirectory,
        shell: shellExecutable,
        tty: background.tty,
        waitUntil: background.waitUntil,
        timeout: step.runShell.timeout,
        env,
      },
      processRegistry,
      driver,
    });
    result.status = launched.status;
    result.description = launched.description;
    if (launched.outputs) result.outputs = launched.outputs;
    return result;
  }

  // Execute command
  const timeout = step.runShell.timeout;
  const options: any = { shell: shellExecutable, env, timeout };
  if (step.runShell.workingDirectory)
    options.cwd = step.runShell.workingDirectory;

  try {
    // spawnCommand stops the command (and its children) when `timeout` passes.
    const commandResult: any = await spawnCommand(
      step.runShell.command,
      step.runShell.args,
      options
    );
    if (commandResult.timedOut) {
      result.status = "FAIL";
      result.description = `${TIMED_OUT} after ${timeout} milliseconds`;
      return result;
    }
    result.outputs.stdio.stdout = commandResult.stdout.replace(/\r$/, "");
    result.outputs.stdio.stderr = commandResult.stderr.replace(/\r$/, "");
    result.outputs.exitCode = commandResult.exitCode;
    if (commandResult.spawnError) {
      result.status = "FAIL";
      result.description = `Couldn't start the command, so check that its shell and workingDirectory exist: ${commandResult.spawnError.message}`;
      return result;
    }
  } catch (error: any) {
    result.status = "FAIL";
    result.description = error.message;
    return result;
  }

  return await assertResult({ config, step, result, endedNote });
}

// A semantic verdict's step description (ADR 01312). `stream` and the number
// are the deciding window's.
function semanticDescription(v: Extract<SemanticMatchResult, { verdict: string }>): string {
  const p = (option: "entailment" | "neutral" | "contradiction") => `${option} ${v.probabilities[option].toFixed(2)}`;
  switch (v.verdict) {
    case "entailment":
      return `${v.stream} entails \`semanticMatch\` (${p("entailment")}).`;
    case "contradiction":
      return `Couldn't match \`semanticMatch\`: ${v.stream} says the opposite (${p("contradiction")}).`;
    case "neutral":
      return `Couldn't match \`semanticMatch\`: neither stdout nor stderr says it (${p("neutral")}).`;
    default:
      return `Couldn't tell whether ${v.stream} entails \`semanticMatch\`: no verdict reached ${THRESHOLD} (${p("entailment")}).`;
  }
}

// Check a finished command's result: exit code, stdio, and saved output.
async function assertResult({
  config,
  step,
  result,
  endedNote,
}: {
  config: any;
  step: any;
  result: any;
  endedNote: string;
}) {
  // Unified assertion model: every implicit check is a `$$` runtime EXPRESSION
  // evaluated by the shared engine (`evaluateImplicitAssertions`). We do NOT
  // compute PASS/FAIL inline here — instead we (1) compute any derived inputs
  // the expressions reference and EXPOSE them as outputs, (2) build the ordered
  // list of APPLICABLE specs, then (3) hand them to the shared engine which
  // performs the in-order evaluation, FAIL short-circuit (later applicable
  // checks become SKIPPED), and the FAIL > WARNING > SKIPPED > PASS roll-up.
  //
  // For runShell the applicable set is: exitCode (always); stdio (only when
  // `step.runShell.stdio` is set); saved-file variation (only when
  // `step.runShell.path` is set AND there is an existing file to compare).
  // Side effects (file writes/overwrite) are preserved exactly and run
  // unconditionally whenever `path` is set, independent of the assertion model.
  const specs: ImplicitAssertionSpec[] = [];
  const descriptions: string[] = [];

  // (a) Exit code ∈ exitCodes (always applicable).
  specs.push({
    statement: `$$outputs.exitCode oneOf ${JSON.stringify(
      step.runShell.exitCodes
    )}`,
    severity: "fail",
  });
  descriptions.push(
    step.runShell.exitCodes.includes(result.outputs.exitCode)
      ? `Returned exit code ${result.outputs.exitCode}.`
      : `Returned exit code ${result.outputs.exitCode}. Expected one of ${JSON.stringify(
          step.runShell.exitCodes
        )}`
  );

  // (b) stdio — APPLICABLE only when `stdio` is set. An object asks a decision
  // model whether stdout or stderr entails `semanticMatch` (ADR 01312), through
  // the host. It's asked only when the exit code passed: a failed exit code
  // skips the check anyway. The verdict is exposed as `outputs.semanticMatch`,
  // and the check stays `$$outputs.stdioMatches == true`.
  const semanticStatement = typeof step.runShell.stdio === "object" ? step.runShell.stdio.semanticMatch : undefined;
  if (semanticStatement !== undefined) {
    const spec: ImplicitAssertionSpec = { statement: `$$outputs.stdioMatches == true`, severity: "fail" };
    result.outputs.stdioMatches = false;
    if (step.runShell.exitCodes.includes(result.outputs.exitCode)) {
      const host = getHost();
      let verdict: SemanticMatchResult;
      try {
        verdict = host.semanticMatch
          ? await host.semanticMatch({
              statement: semanticStatement,
              streams: [
                { name: "stdout", text: result.outputs.stdio.stdout },
                { name: "stderr", text: result.outputs.stdio.stderr },
              ],
              config,
            })
          : { skipped: "this host can't run one" };
      } catch (error: any) {
        // A bug, not a model or config problem: fail, and keep the detail in the debug log.
        log(config, "debug", `semanticMatch error: ${error?.stack ?? error}`);
        verdict = { failed: "an unexpected error stopped the check" };
      }
      result.outputs.semanticMatch = verdict;
      if ("skipped" in verdict) {
        spec.skip = true;
        descriptions.push(`Skipped: couldn't run the decision model, because ${verdict.skipped}.`);
      } else if ("failed" in verdict) {
        descriptions.push(`Couldn't match \`semanticMatch\`: ${verdict.failed}.`);
      } else {
        result.outputs.stdioMatches = verdict.verdict === "entailment";
        if (verdict.verdict === "unsure") spec.severity = "warning";
        descriptions.push(semanticDescription(verdict));
      }
    }
    specs.push(spec);
  } else if (step.runShell.stdio) {
    // The existing "expected found in stdout OR stderr" semantics (substring, or
    // regex when wrapped in /.../) are computed here and EXPOSED as a new boolean
    // output, `result.outputs.stdioMatches`, so the spec is a simple equality
    // (`$$outputs.stdioMatches == true`) — no OR operator needed, and users can
    // reference `$$outputs.stdioMatches` in conditions / custom assertions.
    const isRegex =
      step.runShell.stdio.startsWith("/") && step.runShell.stdio.endsWith("/");
    let stdioMatches: boolean;
    if (isRegex) {
      const regex = new RegExp(step.runShell.stdio.slice(1, -1));
      stdioMatches =
        regex.test(result.outputs.stdio.stdout) ||
        regex.test(result.outputs.stdio.stderr);
    } else {
      stdioMatches =
        result.outputs.stdio.stdout.includes(step.runShell.stdio) ||
        result.outputs.stdio.stderr.includes(step.runShell.stdio);
    }
    result.outputs.stdioMatches = stdioMatches;
    specs.push({
      statement: `$$outputs.stdioMatches == true`,
      severity: "fail",
    });
    descriptions.push(
      stdioMatches
        ? `Found expected output (${step.runShell.stdio}) in stdio.`
        : isRegex
        ? `Couldn't find expected output (${step.runShell.stdio}) in actual output (stdout or stderr).`
        : `Couldn't find expected output (${step.runShell.stdio}) in stdio (stdout or stderr).`
    );
  }

  // (c) Saved-file variation ≤ maxVariation — APPLICABLE only when `path` is
  // set AND an existing file is being compared against. The file-write /
  // overwrite side effects are preserved exactly as before and run
  // unconditionally whenever `path` is set; the assertion is gated on there
  // being a prior file (the "file didn't exist yet → write, NO variation
  // assertion" path emits no variation spec). When applicable, the computed
  // `fractionalDiff` is EXPOSED as `result.outputs.variation` and the spec is
  // `$$outputs.variation <= maxVariation` at WARNING severity. Users can also
  // reference `$$outputs.variation` in conditions / custom assertions.
  if (step.runShell.path) {
    const dir = path.dirname(step.runShell.path);
    // If `dir` doesn't exist, create it
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    // Set filePath
    let filePath = step.runShell.path;
    log(config, "debug", `Saving stdio to file: ${filePath}`);
    // The file holds masked output, and a comparison is masked against masked
    // (ADR 01178). Routing still reads the real stdout from outputs.
    const saved = maskString(result.outputs.stdio.stdout);

    // Check if file already exists
    if (!fs.existsSync(filePath)) {
      // Doesn't exist, save output to file. No prior content to compare against,
      // so there is NO variation assertion in this branch.
      fs.writeFileSync(filePath, saved);
    } else {
      if (step.runShell.overwrite == "false") {
        // File already exists
        descriptions.push(`Didn't save output. File already exists.`);
      }

      // Read existing file
      const existingFile = fs.readFileSync(filePath, "utf8");

      // Calculate fractional diff between existing file content and command output content, not length
      const fractionalDiff = calculateFractionalDifference(
        existingFile,
        saved
      );
      log(config, "debug", `Fractional difference: ${fractionalDiff}`);

      // Expose the computed variation as an output the expression references.
      result.outputs.variation = fractionalDiff;
      specs.push({
        statement: `$$outputs.variation <= ${step.runShell.maxVariation}`,
        severity: "warning",
      });

      // File side effects (write/overwrite) are unchanged from prior behavior.
      if (fractionalDiff > step.runShell.maxVariation) {
        if (step.runShell.overwrite == "aboveVariation") {
          // Overwrite file
          fs.writeFileSync(filePath, saved);
          descriptions.push(`Saved output to file.`);
        }
        descriptions.push(
          `The difference between the existing output and the new output (${fractionalDiff.toFixed(
            2
          )}) is greater than the max accepted variation (${
            step.runShell.maxVariation
          }).`
        );
      } else {
        if (step.runShell.overwrite == "true") {
          // Overwrite file
          fs.writeFileSync(filePath, saved);
          descriptions.push(`Saved output to file.`);
        }
        descriptions.push(
          `Saved-file variation (${fractionalDiff.toFixed(
            2
          )}) is within the max accepted variation (${step.runShell.maxVariation}).`
        );
      }
    }
  }

  // Evaluate the applicable specs through the shared engine against the current
  // step's outputs (including the derived `stdioMatches` / `variation`).
  const ctx = buildConditionContext({ outputs: result.outputs });
  const { assertions, status } = await evaluateImplicitAssertions(specs, ctx);
  result.assertions = assertions;
  result.status = status;
  result.description = descriptions.join(" ") + endedNote;
  return result;
}
