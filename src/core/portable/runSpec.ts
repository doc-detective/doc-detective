// The portable step loop: runs a spec's tests in any host, through the same
// per-step pipeline as the CLI's runStep. Hosts without a browser, shell, or
// app driver run the PORTABLE_ACTIONS and skip the rest.
import { validate } from "../../common/src/validate.js";
import { stepActions } from "../../common/src/stepActions.js";
import { getHost, setHost, type Host } from "./host.js";
import { rollUpResults } from "./helpers.js";
import { prepareStep, finishStep, PORTABLE_ACTIONS, PORTABLE_REGISTRY, portableActionOf } from "./pipeline.js";
import { buildConditionContext, evaluateGuard, resolveStepRouting, computeRetryDelay } from "../routing.js";
import type { RoutingDecision } from "../routing.js";

export { runSpec, PORTABLE_ACTIONS };

type Result = "PASS" | "FAIL" | "WARNING" | "SKIPPED";

export interface StepResult {
  stepId?: string;
  description?: string;
  result: Result;
  resultDescription: string;
  outputs?: any;
  assertions?: any[];
  [action: string]: any;
}

export interface SpecReport {
  result: Result;
  tests: Array<{ testId?: string; description?: string; result: string; steps: StepResult[] }>;
}

export type RunEvent =
  | { type: "test-start"; testIndex: number; test: any }
  | { type: "step-start"; testIndex: number; stepIndex: number; step: any }
  | { type: "step-end"; testIndex: number; stepIndex: number; result: StepResult }
  | { type: "test-end"; testIndex: number; result: Result }
  | { type: "done"; report: SpecReport };

async function runSpec(
  spec: any,
  opts: { host: Host; config?: any; signal?: AbortSignal; onEvent?(e: RunEvent): void }
): Promise<SpecReport> {
  const { host, config = {}, signal } = opts;
  const emit = (event: RunEvent) => opts.onEvent?.(event);
  const validation = validate({ schemaKey: "spec_v3", object: spec });
  if (!validation.valid) throw new Error(`Invalid spec: ${validation.errors}`);

  // Variables and logs reach the shared helpers through the active host.
  // ponytail: one active host per process; concurrent runSpec calls with
  // different hosts would need the host threaded through every helper.
  const previousHost = getHost();
  setHost(host);
  try {
    const tests: SpecReport["tests"] = [];
    for (const [testIndex, test] of (validation.object.tests ?? []).entries()) {
      emit({ type: "test-start", testIndex, test });
      const steps = await runTestSteps(test, testIndex, { host, config, signal, emit });
      const result = rollUpResults(steps) as Result;
      tests.push({ testId: test.testId, description: test.description, result, steps });
      emit({ type: "test-end", testIndex, result });
    }
    const report: SpecReport = { result: rollUpResults(tests) as Result, tests };
    emit({ type: "done", report });
    return report;
  } finally {
    setHost(previousHost);
  }
}

// The CLI's per-step loop (runContext in tests.ts), minus drivers: guards,
// `$$steps` outputs, routing with retries, and skip-after-stop.
async function runTestSteps(
  test: any,
  testIndex: number,
  { host, config, signal, emit }: { host: Host; config: any; signal?: AbortSignal; emit: (e: RunEvent) => void }
): Promise<StepResult[]> {
  const steps: any[] = test.steps ?? [];
  const reports: StepResult[] = [];
  const stepOutputsById: Record<string, any> = {};
  const indexByStepId = new Map<string, number>();
  steps.forEach((step, index) => step.stepId && indexByStepId.set(step.stepId, index));
  let stopReason = "";
  const push = (stepIndex: number, report: StepResult) => {
    reports.push(report);
    emit({ type: "step-end", testIndex, stepIndex, result: report });
  };
  let i = 0;
  let visits = 0;
  const maxVisits = steps.length * 1000 + 1000;
  while (i < steps.length) {
    const stepIndex = i;
    const step = steps[i];
    if (!stopReason && signal?.aborted) stopReason = "Skipped: the run was stopped.";
    if (!stopReason && ++visits > maxVisits) {
      stopReason = `Skipped: routing ran more than ${maxVisits} steps. Check \`goToStep\` for a loop.`;
    }
    if (stopReason) {
      push(stepIndex, { ...step, result: "SKIPPED", resultDescription: stopReason });
      i++;
      continue;
    }
    emit({ type: "step-start", testIndex, stepIndex, step });
    if (step.if) {
      const guardPassed = await evaluateGuard(step.if, buildConditionContext({ steps: stepOutputsById }));
      if (!guardPassed) {
        push(stepIndex, { ...step, result: "SKIPPED", resultDescription: "Skipped: guard `if` condition not met." });
        i++;
        continue;
      }
    }
    const action = portableActionOf(step);
    if (!action) {
      const name = stepActions.find((key) => key in step) ?? "This step";
      push(stepIndex, { ...step, result: "SKIPPED", resultDescription: `${name} isn't available in the ${host.name} host.` });
      i++;
      continue;
    }

    const runOnce = async (): Promise<StepResult> => {
      // Each attempt starts from the authored step, as the CLI's retries do.
      const attempt = prepareStep(structuredClone(step));
      const startedAt = Date.now();
      const actionResult = await PORTABLE_REGISTRY[action]({
        config,
        step: attempt,
        host,
        openApiDefinitions: config.integrations?.openApi,
      });
      const r = await finishStep({ config, step: attempt, actionResult, host });
      const { status, description, ...rest } = r;
      return {
        ...attempt,
        ...rest,
        result: status,
        resultDescription: description,
        startedAt: new Date(startedAt).toISOString(),
        durationMs: Date.now() - startedAt,
      };
    };

    let report = await runOnce();
    let attempts = 1;
    let decision: RoutingDecision;
    while (true) {
      if (step.stepId) stepOutputsById[step.stepId] = { outputs: report.outputs ?? {} };
      const context = buildConditionContext({ outputs: report.outputs, steps: stepOutputsById });
      decision = await resolveStepRouting({ status: report.result as any, step, context });
      if (decision.action !== "retry") break;
      if (attempts > decision.limit) {
        decision = await resolveStepRouting({ status: report.result as any, step, context, skipRetry: true });
        break;
      }
      const waitMs = computeRetryDelay(decision.delay, decision.backoff, attempts - 1);
      if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
      attempts++;
      report = await runOnce();
    }
    if (attempts > 1) report.attempts = attempts;
    push(stepIndex, report);

    if (decision.action === "stop") {
      stopReason =
        report.result === "FAIL" ? "Skipped: a prior step failed." : "Skipped: a prior step stopped execution (routing).";
      i++;
    } else if (decision.action === "goToStep") {
      const target = indexByStepId.get(decision.stepId);
      if (target === undefined) {
        report.result = "FAIL";
        report.resultDescription = [report.resultDescription, `Couldn't route to step \`${decision.stepId}\`: no step has that \`stepId\`.`]
          .filter(Boolean)
          .join(" ");
        stopReason = `Skipped: routing \`goToStep\` target \`${decision.stepId}\` doesn't exist.`;
        i++;
      } else {
        i = target;
      }
    } else {
      i++;
    }
  }
  return reports;
}
