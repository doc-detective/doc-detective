// Runs a spec's tests in any host, through the same step loop (loop.ts) and
// per-step pipeline as the CLI. Hosts without a browser, shell, or app driver
// run the PORTABLE_ACTIONS and skip the rest.
import { validate } from "../../common/src/validate.js";
import { stepActions } from "../../common/src/stepActions.js";
import { contentHash } from "../../common/src/textUtils.js";
import { getHost, setHost, type Host } from "./host.js";
import { isLegacySpec, LEGACY_SPEC, limitsContexts, log, rollUpResults, sleep } from "./helpers.js";
import { prepareStep, finishStep, PORTABLE_ACTIONS, PORTABLE_REGISTRY, portableActionOf } from "./pipeline.js";
import { runStepLoop, prepareSteps, visitStamper, scopeGuardPasses } from "./loop.js";
import { openApiDefinitionsFor } from "./openapiDefinitions.js";
import { loadSpec, applyInputDefaults, type LoadSpecOptions } from "./loadSpec.js";

export { runSpec, PORTABLE_ACTIONS };

type Result = "PASS" | "FAIL" | "WARNING" | "SKIPPED";

export interface StepResult {
  stepId?: string;
  description?: string;
  result: Result;
  resultDescription: string;
  outputs?: any;
  assertions?: any[];
  attempts?: number;
  visit?: number;
  [action: string]: any;
}

export interface SpecReport {
  specId?: string;
  result: Result;
  tests: Array<{ testId?: string; description?: string; result: string; resultDescription?: string; steps: StepResult[] }>;
}

export type RunEvent =
  | { type: "test-start"; testIndex: number; test: any }
  | { type: "step-start"; testIndex: number; stepIndex: number; step: any }
  | { type: "step-retry"; testIndex: number; stepIndex: number; attempt: number; limit: number }
  | { type: "step-end"; testIndex: number; stepIndex: number; result: StepResult }
  | { type: "test-end"; testIndex: number; result: Result; resultDescription?: string }
  | { type: "done"; report: SpecReport };

type RunOptions = { host: Host; config?: any; signal?: AbortSignal; onEvent?(e: RunEvent): void } & Pick<LoadSpecOptions, "locate" | "workflowId">;

// Variables and logs reach the shared helpers through the active host, so runs
// take turns: two widgets on one page would otherwise read each other's
// variables. ponytail: one run at a time per page; give each run its own host,
// threaded through every helper, if two widgets need to run concurrently.
let queue: Promise<unknown> = Promise.resolve();

// `spec` is a spec or an Arazzo document, opened with loadSpec (ADR 01298).
// `config.allowUnsafeSteps: true` runs unsafe steps, as in the CLI. Without it
// they're SKIPPED: a page shouldn't run them for a reader by default.
function runSpec(spec: any, opts: RunOptions): Promise<SpecReport> {
  const run = queue.then(() => runSpecNow(spec, opts));
  queue = run.catch(() => {});
  return run;
}

async function runSpecNow(doc: any, opts: RunOptions): Promise<SpecReport> {
  const { host, config = {}, signal, locate, workflowId } = opts;
  const emit = (event: RunEvent) => opts.onEvent?.(event);
  // Assertions, conditions, and schema checks all compile code. Without it every
  // check would fail for a reason that has nothing to do with the API.
  try {
    new Function("");
  } catch {
    throw new Error("Couldn't run the spec: this page's Content Security Policy blocks `'unsafe-eval'`, which the checks need. Add `'unsafe-eval'` to the policy's `script-src`.");
  }
  // A stopped run loads no more descriptions, to translate or for its steps.
  const openApi = host.openApi && {
    ...host.openApi,
    loadDescription: async (path: string, origin?: string) => {
      if (signal?.aborted) throw new Error("Couldn't run the spec: the run was stopped before its OpenAPI descriptions loaded.");
      return host.openApi!.loadDescription(path, origin ?? config.origin);
    },
  };
  const { spec, inputs } = await loadSpec(doc, { host: { name: host.name, openApi }, locate, workflowId });
  if (isLegacySpec(spec)) throw new Error(LEGACY_SPEC);
  const validation = validate({ schemaKey: "spec_v3", object: spec });
  if (!validation.valid) throw new Error(`Couldn't run the spec: it isn't a valid spec (${validation.errors}).`);
  // The authored spec, not the validated one: a generated stepId hashes the
  // step as authored, as the CLI's does, and the loop makes each step effective.
  // A JSON copy, as the CLI reads it, so steps a caller shares between tests
  // stay apart.
  const resolved = JSON.parse(JSON.stringify(spec));
  const specId: string = resolved.specId || `spec~${contentHash(resolved)}`;
  // The CLI expands `before` and `after` into the step list; a portable host
  // doesn't, so a test with them would report a result without its setup or cleanup.
  for (const [index, test] of (resolved.tests ?? []).entries()) {
    const key = ["before", "after"].find((k) => test[k] !== undefined);
    if (key) throw new Error(`Couldn't run the spec: test \`${test.testId ?? index + 1}\` has \`${key}\` steps, which the ${host.name} host can't run.`);
    // Nor does it route between tests, so a test the author meant to skip would run.
    const handler = ["onPass", "onFail", "onWarning", "onSkip"].find((k) => test[k]?.some((entry: any) => entry.goToTest !== undefined || entry.stop === "spec"));
    if (handler) throw new Error(`Couldn't run the spec: test \`${test.testId ?? index + 1}\` has an \`${handler}\` that routes to other tests (\`goToTest\` or \`stop: "spec"\`), which the ${host.name} host can't do.`);
  }

  const previousHost = getHost();
  setHost(host);
  // The host may run another spec next, whose defaults aren't these.
  const removeDefaults = applyInputDefaults(inputs, host.env);
  try {
    const warn = (message: string) => log(config, "warning", message);
    const specSkipped =
      resolved.if !== undefined && !(await scopeGuardPasses({ scope: "Spec", id: specId, guard: resolved.if, warn }));
    const tests: SpecReport["tests"] = [];
    const openApiCache = new Map<string, Promise<any>>();
    for (const [testIndex, test] of (resolved.tests ?? []).entries()) {
      const testId: string = test.testId || `${specId}~${contentHash(test)}`;
      emit({ type: "test-start", testIndex, test });
      let skipReason: string | undefined;
      if (specSkipped) skipReason = "Skipped: spec guard `if` condition not met.";
      else if (test.if !== undefined && !(await scopeGuardPasses({ scope: "Test", id: testId, guard: test.if, warn }))) {
        skipReason = "Skipped: test guard `if` condition not met.";
      }
      // As resolveTests picks it: the test's, else the spec's, else the config's.
      // A portable host can't check a context, so it can't say the test belongs here.
      else if (limitsContexts(test.runOn ?? resolved.runOn ?? config.runOn)) {
        skipReason = `Skipped: \`runOn\` limits this test to certain contexts, which the ${host.name} host can't check.`;
      }
      if (skipReason) {
        tests.push({ testId, description: test.description, result: "SKIPPED", resultDescription: skipReason, steps: [] });
        emit({ type: "test-end", testIndex, result: "SKIPPED", resultDescription: skipReason });
        continue;
      }
      // The CLI's OpenAPI definitions for this test, as config.integrations.openApi.
      // Spec and test both from the validated copy, so their openApi entries share defaults.
      // A stopped run only skips steps, so it loads nothing.
      const testConfig = signal?.aborted
        ? config
        : await openApiDefinitionsFor({
            config,
            spec: validation.object,
            test: validation.object.tests?.[testIndex] ?? test,
            host: { ...host, openApi },
            cache: openApiCache,
          });
      const steps = await runTestSteps(test, testId, testIndex, { host, config: testConfig, signal, emit });
      const result = rollUpResults(steps) as Result;
      tests.push({ testId, description: test.description, result, steps });
      emit({ type: "test-end", testIndex, result });
    }
    const report: SpecReport = { specId, result: rollUpResults(tests) as Result, tests };
    emit({ type: "done", report });
    return report;
  } finally {
    removeDefaults();
    setHost(previousHost);
  }
}

async function runTestSteps(
  test: any,
  testId: string,
  testIndex: number,
  { host, config, signal, emit }: { host: Host; config: any; signal?: AbortSignal; emit: (e: RunEvent) => void }
): Promise<StepResult[]> {
  const steps: any[] = test.steps ?? [];
  prepareSteps(steps, testId);
  const reports: StepResult[] = [];
  const indexes: number[] = [];
  const visits = visitStamper();
  let current = 0;
  const push = (report: StepResult, stepIndex = current) => {
    visits.stamp(report);
    reports.push(report);
    indexes.push(stepIndex);
    emit({ type: "step-end", testIndex, stepIndex, result: report });
  };
  await runStepLoop(steps, {
    allowUnsafe: config.allowUnsafeSteps === true,
    unsafeDescription: "Skipped: unsafe steps aren't allowed. Set `allowUnsafeSteps` in the config to run them.",
    push,
    // The step that routed goes FAIL; its row gets a second step-end.
    failRouted: (reason) => {
      const last = reports.pop();
      const stepIndex = indexes.pop();
      if (!last) return;
      visits.unstamp(last.stepId);
      push({ ...last, result: "FAIL", resultDescription: [last.resultDescription, reason].filter(Boolean).join(" ") }, stepIndex);
    },
    onStepStart: (step, stepIndex) => {
      current = stepIndex;
      emit({ type: "step-start", testIndex, stepIndex, step });
    },
    aborted: () => Boolean(signal?.aborted),
    delay: (ms) => sleep(ms, signal),
    onRetry: (_step, stepIndex, attempt, limit) => emit({ type: "step-retry", testIndex, stepIndex, attempt, limit }),
    runStep: async (step) => {
      const action = portableActionOf(step);
      if (!action) {
        const name = stepActions.find((key) => key in step);
        return { status: "SKIPPED", description: `Skipped: ${name ? `\`${name}\`` : "this step"} isn't available in the ${host.name} host.` };
      }
      // In place: the loop gives each attempt the authored step, and routing reads this one.
      let attempt: any;
      try {
        attempt = prepareStep(step);
      } catch (error: any) {
        return { status: "FAIL", description: error.message };
      }
      // The run can be stopped while the step reads its OpenAPI description.
      let stopped = false;
      const http: Host["http"] = (request) => {
        if (!signal?.aborted) return host.http(request);
        stopped = true;
        return Promise.reject(new Error("The run was stopped."));
      };
      const actionResult = await PORTABLE_REGISTRY[action]({
        config,
        step: attempt,
        host: { ...host, http },
        openApiDefinitions: config.integrations?.openApi,
        signal,
      });
      if (stopped) return { ...attempt, status: "SKIPPED", description: "Skipped: the run was stopped." };
      return { ...attempt, ...(await finishStep({ config, step: attempt, actionResult, host })) };
    },
  });
  return reports;
}
