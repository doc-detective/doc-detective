// The per-step pipeline every host shares: prepareStep before the action,
// the portable action registry, and finishStep after it. The CLI's runStep
// and the portable runSpec both run these, so a step behaves the same in each.
import { validate } from "../../common/src/validate.js";
import { normalize } from "../../common/src/normalize/index.js";
import { getHost, type Host } from "./host.js";
import { log, noteBodyVariables, replaceEnvs } from "./helpers.js";
import { resolveExpressionOrThrow } from "../expressions.js";
import { evaluateCustomAssertions, customAssertionsReferenceSteps } from "../routing.js";
import { registerExport } from "../masking.js";
import { httpRequest } from "./actions/httpRequest.js";
import { checkLink } from "./actions/checkLink.js";
import { wait } from "./actions/wait.js";
import { loadVariables } from "./actions/loadVariables.js";

export { prepareStep, useEffectiveStep, portableActionOf, finishStep };

export type PortableActionArgs = {
  config: any;
  step: any;
  host: Host;
  driver?: any;
  openApiDefinitions?: any[];
  /** Ends a `wait` or a retry delay early. */
  signal?: AbortSignal;
};

// One entry per action the portable core runs. A host runs any of these; the
// Node runner keeps its own handlers for the rest.
export const PORTABLE_REGISTRY: Record<string, (args: PortableActionArgs) => Promise<any>> = {
  httpRequest: ({ config, step, host, openApiDefinitions }) =>
    httpRequest({ config, step, host, openApiDefinitions }),
  checkLink: ({ config, step, host, signal }) => checkLink({ config, step, host, signal }),
  wait: ({ step, driver, signal }) => wait({ step, driver, signal }),
  loadVariables: ({ step, host }) => loadVariables({ step, host }),
};
export const PORTABLE_ACTIONS: string[] = Object.keys(PORTABLE_REGISTRY);

function portableActionOf(step: any): string | undefined {
  return PORTABLE_ACTIONS.find((action) => typeof step?.[action] !== "undefined");
}

// Make a step its effective form, the one validate() returns: shorthand
// expanded and defaults filled (ADR 01167). In place, so the report that spreads
// this step echoes it and the runner's markers (`__autoRecord`, the hidden
// `_fromAfter`) survive. An invalid step stays as it is; its handler says why.
// validate() leaves a whole-variable action, such as `"goTo": "$NAV"`, as
// authored, because the variable can hold the whole action object. After
// substitution, `substituted` normalizes one that's left, an unset variable, as
// text. That second, literal pass is on purpose. A variable that resolved was
// normalized by the first pass, and every pass is idempotent, so the second
// changes only an unset variable's text.
function useEffectiveStep(step: any, { substituted = false } = {}) {
  const authored = Object.fromEntries(Object.entries(step).filter(([key]) => !key.startsWith("__")));
  const validation = validate({ schemaKey: "step_v3", object: authored });
  if (!validation.valid) return;
  if (substituted) normalize("step_v3", validation.object, { literal: true });
  Object.assign(step, validation.object);
}

// Substitute variables into a step and make it effective. Returns the step.
function prepareStep(step: any): any {
  // Load values from environment variables, except in conditions: the step's
  // `if` and `assertions`, and its routing entries' `if`. Those bind variables
  // as data when they're evaluated (ADR 01264); splicing a raw value in here
  // would let it run as code.
  const conditions: Array<[any, string, any]> = [];
  const holdCondition = (owner: any, key: string) => {
    // Detach the value, so `replaceEnvs` never walks it: it rewrites arrays in
    // place, and a self-referencing variable would recurse without end.
    if (owner && typeof owner === "object" && key in owner) {
      conditions.push([owner, key, owner[key]]);
      delete owner[key];
    }
  };
  holdCondition(step, "if");
  holdCondition(step, "assertions");
  for (const key of ["onPass", "onFail", "onWarning", "onSkip"]) {
    if (Array.isArray(step?.[key])) step[key].forEach((entry: any) => holdCondition(entry, "if"));
  }
  // A live shell expands its own variables (ADR 01265). replaceEnvs still
  // walks these fields, which registers what it substitutes for masking, and
  // then they get their authored text back.
  const liveShellFields: [any, string, any][] = [];
  for (const action of ["runShell", "runCode"]) {
    const payload = step?.[action];
    if (payload && typeof payload === "object" && payload.surface !== undefined) {
      for (const key of ["command", "args", "code"]) {
        if (key in payload) liveShellFields.push([payload, key, structuredClone(payload[key])]);
      }
    }
  }
  noteBodyVariables(step);
  try {
    step = replaceEnvs(step);
    // Now, not in the action: an empty `$BASE` in `$BASE/users` has to leave a
    // path, before anything adds a protocol and makes `users` the host.
    if (step?.httpRequest) step.httpRequest = replaceEnvs(step.httpRequest, { fillEmpty: true });
  } finally {
    for (const [owner, key, condition] of conditions) owner[key] = condition;
    for (const [owner, key, authored] of liveShellFields) owner[key] = authored;
  }
  // Not a redundant re-validation. validate() leaves a whole-variable value such
  // as "goTo": "$URL" as authored, so this pass normalizes it now that it's
  // substituted. It also normalizes the authored steps getRunner() callers pass.
  useEffectiveStep(step, { substituted: true });
  return step;
}

// After the action: author-written custom assertions, then the `variables`
// export into the host's env.
async function finishStep({
  config = {},
  step,
  actionResult,
  metaValues = {},
  platform,
  host = getHost(),
}: {
  config?: any;
  step: any;
  actionResult: any;
  metaValues?: any;
  platform?: string;
  host?: Host;
}): Promise<any> {
  // Evaluate author-written custom assertions (`step.assertions`). Strictly
  // additive: with no usable `assertions` field this is a no-op and the
  // actionResult is byte-identical. Folds custom records into
  // actionResult.assertions and re-rolls actionResult.status. See
  // evaluateCustomAssertions for the execution-error -> SKIPPED and
  // implicit-FAIL short-circuit semantics.
  if (step.assertions && actionResult) {
    // Custom assertions are evaluated with an empty `steps` map (cross-step
    // `$$steps.*` is deferred), so a `$$steps.*` reference always fails closed —
    // turning a passing step into a FAIL with no explanation. Warn the author
    // (parity with the spec/test-scope `guardReferencesSteps` warning) rather
    // than letting the misuse silently fail the step.
    if (customAssertionsReferenceSteps(step)) {
      log(
        config,
        "warning",
        `Step '${step.stepId || "(unnamed)"}': a custom assertion references '$$steps.*', which is not available to custom assertions yet — the assertion will always fail closed (the step fails). Remove the '$$steps.*' reference or assert on '$$outputs.*' instead.`
      );
    }
    await evaluateCustomAssertions({
      step,
      actionResult,
      platform,
    });
  }

  // If variables are defined, resolve and set them
  if (step.variables) {
    await Promise.all(
      Object.keys(step.variables).map(async (key: string) => {
        const expression = step.variables[key];
        // Missing values stay literal, but a failed evaluation fails the step,
        // so later steps don't run with expression text as a value.
        try {
          // String(), as process.env stores every value.
          host.env[key] = String(
            await resolveExpressionOrThrow({
              expression: expression,
              context: { ...metaValues, ...actionResult.outputs },
            })
          );
          // Masked from here on when the run references it (ADR 01178).
          registerExport(key, host.env[key]);
        } catch (error: any) {
          // An earlier failure is the one that matters to the reader.
          if (actionResult.status !== "FAIL") {
            actionResult.description = `Couldn't set variable ${key}: ${error.message}`;
          }
          actionResult.status = "FAIL";
        }
      })
    );
  }
  return actionResult;
}
