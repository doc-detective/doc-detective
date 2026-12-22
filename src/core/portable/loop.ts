// The step loop every host shares (ADR 01300): guard `if`, the `unsafe` gate,
// `$$steps.<id>.outputs`, onPass/onFail/onWarning/onSkip routing with retries
// and `goToStep`, and skip-after-stop. The CLI's runContext and the portable
// runSpec both run it; each injects how a step runs and what happens around it
// (drivers, screenshots, recordings) through the hooks.
import { contentHash } from "../../common/src/textUtils.js";
import { sanitizeFilesystemName } from "./helpers.js";
import { useEffectiveStep, type StepContext } from "./pipeline.js";
import {
  buildConditionContext,
  evaluateGuard,
  guardReferencesSteps,
  resolveStepRouting,
  computeRetryDelay,
} from "../routing.js";
import type { RoutingDecision } from "../routing.js";

export { runStepLoop, deriveStepIds, prepareSteps, visitStamper, scopeGuardPasses, scopeGuardWarning };

export interface StepLoopHooks {
  platform?: string;
  /** `config.allowUnsafeSteps === true`. Unsafe steps are SKIPPED otherwise. */
  allowUnsafe: boolean;
  /** The resultDescription of an unsafe step the gate skipped. */
  unsafeDescription: string;
  /** Runs one attempt of a step. Returns the raw result: `{ status, description, ...rest }`. */
  runStep(step: any, stepIndex: number, context: StepContext): Promise<any>;
  /** Records a step report. */
  push(report: any): void;
  /** Fails the last report pushed, adding `reason` to its description. */
  failRouted(reason: string): void;
  /** Each visit to a step, before anything else decides its fate. */
  onStepStart?(step: any, stepIndex: number): void;
  onUnsafeSkip?(step: any): void;
  /** Stops the run before the next step (an abort signal). */
  aborted?(): boolean;
  /** Waits out a retry delay. A host that can abort ends the wait early. */
  delay?(ms: number): Promise<void>;
  /** A reason to skip a step that would otherwise run, with no routing. */
  blockedReason?(step: any): string | undefined;
  /** Before the step's first attempt. */
  beforeRun?(step: any): void;
  onRetry?(step: any, stepIndex: number, attempt: number, limit: number): void;
  /** Stops retrying, then stops the test, whatever the routing says. */
  forceStop?(): boolean;
  /** After the final attempt, before the report is pushed. May add to it. */
  afterRun?(step: any, stepIndex: number, report: any): Promise<void>;
}

// The ID each of a test's steps runs under. An authored one stays. Any other
// comes from the test ID and a hash of the step's authored definition, so the
// same step keeps the same ID (and any `screenshot: true` default filename)
// across runs. `contentHash` skips `stepId`, so specs that name some steps get
// the same IDs for the rest. Sanitized because the ID doubles as a screenshot
// filename; identical steps get an ordinal suffix. Affected selection derives
// the same IDs, to find the default files of captures (ADR 01295).
function deriveStepIds(steps: any[], testId: unknown): string[] {
  const used = new Set(steps.map((s: any) => s.stepId).filter(Boolean));
  return steps.map((step) => {
    if (step.stepId) return step.stepId;
    // getRandomValues, not randomUUID: randomUUID needs a secure context, and
    // a widget can run on a plain-HTTP page.
    const random = Array.from(globalThis.crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");
    const baseId = sanitizeFilesystemName(`${testId}~s${contentHash(step)}`, `step-${random}`);
    let stepId = baseId;
    for (let suffix = 2; used.has(stepId); suffix++) stepId = `${baseId}-${suffix}`;
    used.add(stepId);
    return stepId;
  });
}

// Give every step its ID before the loop, since `goToStep` can target a step
// that hasn't run. After the IDs, which hash the authored steps, each step
// becomes its effective form, so steps that never run still report it (ADR 01167).
function prepareSteps(steps: any[], testId: string): void {
  const ids = deriveStepIds(steps, testId);
  steps.forEach((step, index) => {
    step.stepId = ids[index];
    useEffectiveStep(step);
  });
}

// Stamps `visit` (1-based) on a report once a `goToStep` loop records the same
// step more than once. A single-visit report has no `visit`, like `attempts`.
function visitStamper() {
  const counts = new Map<string, number>();
  return {
    stamp(report: any) {
      if (!report.stepId) return;
      const n = (counts.get(report.stepId) ?? 0) + 1;
      counts.set(report.stepId, n);
      if (n > 1) report.visit = n;
    },
    unstamp(stepId: string | undefined) {
      if (stepId) counts.set(stepId, (counts.get(stepId) ?? 1) - 1);
    },
  };
}

// Tests aren't sequenced against each other, so `$$steps.*` can't resolve in a
// spec's or test's guard: the guard fails closed, with this warning.
function scopeGuardWarning(scope: "Spec" | "Test", id: string, guard: any): string | undefined {
  if (!guardReferencesSteps(guard)) return undefined;
  const lower = scope.toLowerCase();
  return `${scope} '${id}': 'if' references '$$steps.*', which is not available at ${lower} scope — the guard will always fail closed (the ${lower} is always skipped). Use '$$steps.*' only in step-level 'if'.`;
}

// A spec's or test's guard `if`, evaluated once against the platform.
async function scopeGuardPasses({
  scope,
  id,
  guard,
  platform,
  warn,
}: {
  scope: "Spec" | "Test";
  id: string;
  guard: any;
  platform?: string;
  warn(message: string): void;
}): Promise<boolean> {
  const warning = scopeGuardWarning(scope, id, guard);
  if (warning) warn(warning);
  return evaluateGuard(guard, buildConditionContext({ platform }));
}

const missingStepReason = (stepId: string) => `Couldn't route to step \`${stepId}\`: no step has that \`stepId\`.`;

async function runStepLoop(steps: any[], hooks: StepLoopHooks): Promise<{ stopped: boolean }> {
  const { platform } = hooks;
  // Execution stops downstream of a failure or a routing `stop`. The reason
  // defaults to the failure wording; a non-failure stop overwrites it.
  let stopped = false;
  let stopReason = "Skipped: a prior step failed.";
  // First occurrence wins, so a duplicated stepId routes to the earliest one.
  const indexByStepId = new Map<string, number>();
  steps.forEach((s: any, idx: number) => {
    if (s.stepId && !indexByStepId.has(s.stepId)) indexByStepId.set(s.stepId, idx);
  });
  // Each completed step's outputs, for later fields, guards, and routing to read
  // through `$$steps.<stepId>.outputs.*`.
  const stepOutputsById: Record<string, any> = {};
  // Running a step substitutes its variables in place, which its report and
  // routing then read. So a second visit or a retry first gets the step back as
  // authored, to read the variables' current values. In place, which keeps the
  // hidden `_fromAfter`; reports hold the old nested values.
  const authored: any[] = [];
  const restore = (index: number) => {
    const step = steps[index];
    if (!(index in authored)) authored[index] = structuredClone(step);
    else {
      for (const key of Object.keys(step)) delete step[key];
      Object.assign(step, structuredClone(authored[index]));
    }
  };

  let i = 0;
  // Apply onSkip for a reached-but-skipped step (unsafe or guard `if` false).
  // `retry` means nothing for a step that never ran, so it's skipped over and a
  // later entry can apply. Returns true when it jumped.
  const routeSkip = async (step: any): Promise<boolean> => {
    const decision = await resolveStepRouting({
      status: "SKIPPED",
      step,
      context: buildConditionContext({ platform, steps: stepOutputsById }),
      skipRetry: true,
    });
    if (decision.action === "stop") {
      stopped = true;
      stopReason = "Skipped: a prior step stopped execution (routing).";
      return false;
    }
    if (decision.action === "goToStep") {
      const target = indexByStepId.get(decision.stepId);
      if (target === undefined) {
        hooks.failRouted(missingStepReason(decision.stepId));
        stopped = true;
        stopReason = `Skipped: routing \`goToStep\` target \`${decision.stepId}\` doesn't exist.`;
        return false;
      }
      i = target; // flow != verdict: a jump doesn't stop execution
      return true;
    }
    return false;
  };

  // A fail-safe against a `goToStep` loop: linear execution never reaches the
  // cap, but a backward jump that never makes progress would.
  let totalVisits = 0;
  const maxVisits = steps.length * 1000 + 1000;
  while (i < steps.length) {
    const stepIndex = i;
    const step = steps[i];

    if (++totalVisits > maxVisits) {
      // A force-terminated loop must not report green.
      hooks.failRouted(`Couldn't finish the context: routing ran more than ${maxVisits} steps. Check \`goToStep\` for a loop.`);
      stopped = true;
      break;
    }
    restore(stepIndex);
    hooks.onStepStart?.(step, stepIndex);
    if (!stopped && hooks.aborted?.()) {
      stopped = true;
      stopReason = "Skipped: the run was stopped.";
    }

    // The safety gate comes first, so it also holds for cleanup steps. Only a
    // reached step fires onSkip, not one downstream of a stop.
    if (step.unsafe && !hooks.allowUnsafe) {
      hooks.onUnsafeSkip?.(step);
      hooks.push({ ...step, result: "SKIPPED", resultDescription: hooks.unsafeDescription });
      if (!stopped && (await routeSkip(step))) continue;
      i++;
      continue;
    }

    // Cleanup (`_fromAfter`) steps run whatever stopped execution.
    if (stopped && !step._fromAfter) {
      hooks.push({ ...step, result: "SKIPPED", resultDescription: stopReason });
      i++;
      continue;
    }
    const blocked = hooks.blockedReason?.(step);
    if (blocked) {
      hooks.push({ ...step, result: "SKIPPED", resultDescription: blocked });
      i++;
      continue;
    }

    // Guard `if`, before the action runs. It reads `$$platform` and prior
    // steps' `$$steps.<id>.outputs.*`, not the step's own outputs, and fails
    // closed. A false guard skips this step only.
    if (step.if) {
      const passed = await evaluateGuard(step.if, buildConditionContext({ platform, steps: stepOutputsById }));
      if (!passed) {
        hooks.push({ ...step, result: "SKIPPED", resultDescription: "Skipped: guard `if` condition not met." });
        if (!stopped && (await routeSkip(step))) continue;
        i++;
        continue;
      }
    }

    // An abort during the guard stops the step before its action starts.
    if (!stopped && hooks.aborted?.()) {
      stopped = true;
      stopReason = "Skipped: the run was stopped.";
      hooks.push({ ...step, result: "SKIPPED", resultDescription: stopReason });
      i++;
      continue;
    }

    hooks.beforeRun?.(step);
    // One attempt: run the step and shape its report. The timing goes on after
    // the spread, so an authored `duration` input can't clobber it, and a
    // retried step reports its final attempt's time (ADR 01083).
    const runOnce = async () => {
      const startedAt = Date.now();
      const { status, description, ...rest } = await hooks.runStep(step, stepIndex, { platform, steps: stepOutputsById });
      return {
        ...step,
        ...rest,
        result: status,
        resultDescription: description,
        startedAt: new Date(startedAt).toISOString(),
        durationMs: Date.now() - startedAt,
      } as any;
    };

    // A `retry` decision re-runs the whole step, up to `limit` retries, waiting
    // `delay` with fixed or exponential backoff. Once exhausted, routing is
    // resolved again without retry entries to get the terminal action. Routing
    // chooses flow only; the result is the final attempt's.
    let report = await runOnce();
    let attempts = 1;
    let decision: RoutingDecision;
    while (true) {
      // The step's own `$$steps.<id>` is readable by its routing, and the final
      // value is what later steps see.
      if (step.stepId) stepOutputsById[step.stepId] = { outputs: report.outputs ?? {} };
      const context = buildConditionContext({ platform, outputs: report.outputs, steps: stepOutputsById });
      decision = await resolveStepRouting({ status: report.result, step, context });
      if (decision.action !== "retry" || hooks.forceStop?.()) break;
      if (attempts > decision.limit) {
        decision = await resolveStepRouting({ status: report.result, step, context, skipRetry: true });
        break;
      }
      const waitMs = computeRetryDelay(decision.delay, decision.backoff, attempts - 1);
      if (waitMs > 0 && !hooks.aborted?.()) {
        await (hooks.delay?.(waitMs) ?? new Promise((resolve) => setTimeout(resolve, waitMs)));
      }
      // An abort during the delay keeps the last attempt's result and stops.
      if (hooks.aborted?.()) {
        decision = { action: "stop", scope: "test" };
        break;
      }
      hooks.onRetry?.(step, stepIndex, attempts + 1, decision.limit);
      // A subscriber can abort on that event too.
      if (hooks.aborted?.()) {
        decision = { action: "stop", scope: "test" };
        break;
      }
      attempts++;
      restore(stepIndex);
      report = await runOnce();
    }
    if (attempts > 1) report.attempts = attempts;
    if (hooks.forceStop?.()) decision = { action: "stop", scope: "test" };
    await hooks.afterRun?.(step, stepIndex, report);
    hooks.push(report);

    // A cleanup step never stops execution, so it can't skip later cleanup;
    // its FAIL still counts in the rollup.
    if (decision.action === "stop" && !step._fromAfter) {
      stopped = true;
      // An abort that ended a retry is the cause, whatever the result.
      stopReason = hooks.aborted?.()
        ? "Skipped: the run was stopped."
        : report.result === "FAIL"
          ? "Skipped: a prior step failed."
          : "Skipped: a prior step stopped execution (routing).";
      i++;
    } else if (decision.action === "goToStep") {
      const target = indexByStepId.get(decision.stepId);
      if (target === undefined) {
        hooks.failRouted(missingStepReason(decision.stepId));
        stopped = true;
        stopReason = `Skipped: routing \`goToStep\` target \`${decision.stepId}\` doesn't exist.`;
        i++;
      } else {
        i = target;
      }
    } else {
      i++;
    }
  }
  // A context retry or a `goToTest` revisit runs these steps again, so leave
  // them as authored (ADR 01304). The reports keep the values they ran with.
  authored.forEach((_step, index) => restore(index));
  return { stopped };
}
