// The per-step pipeline every host shares: prepareStep before the action,
// the portable action registry, and finishStep after it. The CLI's runStep
// and the portable runSpec both run these, so a step behaves the same in each.
import { validate } from "../../common/src/validate.js";
import { normalize } from "../../common/src/normalize/index.js";
import { getHost, type Host } from "./host.js";
import { log, noteBodyVariables, replaceEnvs } from "./helpers.js";
import { asText, EMBEDDED, FUNCTION_CALL, replaceMetaValues, resolveExpressionOrThrow, resolveFieldExpression, resolveVariableCall, resolveVariableTemplate, UnresolvedExpression } from "../expressions.js";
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

/** What a step's expressions read, beside its own outputs. */
export type StepContext = {
  platform?: string;
  /** Each completed step's outputs, by `stepId`. */
  steps?: Record<string, { outputs?: any }>;
};

// How to read each of a step's `variables` after the action: as a template with
// `{{...}}`, as a function call, or as text with references. The authored text
// decides, so a `$NAME` value that looks like code is only text (ADR 01328).
type VariableKind = "template" | "call" | "text";
const variableKinds = new WeakMap<object, Map<string, VariableKind>>();
const variableKind = (authored: string): VariableKind =>
  authored.search(EMBEDDED) !== -1 ? "template" : FUNCTION_CALL.test(authored) ? "call" : "text";

// Step keys with their own time to resolve, and the ID routing looks up.
const NOT_FIELDS = new Set(["stepId", "if", "assertions", "variables"]);

// Evaluate the `{{...}}` in a step's fields, in place (ADR 01328). Each leaves a
// marker, and `restore` puts its value there once `replaceEnvs` has run, so
// neither pass reads what the other put in. One that can't be resolved stays as
// written, for the report, and its message goes in `failures`.
async function holdExpressions(step: any, context: StepContext) {
  const values: any[] = [];
  const failures = new Set<string>();
  const MARKER = /\uE000(\d+)\uE001/g;
  const wholeMarker = (value: any): number | undefined => {
    const match = typeof value === "string" ? /^\uE000(\d+)\uE001$/.exec(value) : null;
    return match && Number(match[1]) < values.length ? Number(match[1]) : undefined;
  };
  const hold = async (text: string, inData: boolean): Promise<string> => {
    let out = "";
    let last = 0;
    for (const match of text.matchAll(EMBEDDED)) {
      const isWhole = match[0].length === text.length;
      const resolved = await resolveFieldExpression(match[0], match[1].trim(), context, isWhole && inData).catch((error) => {
        if (!(error instanceof UnresolvedExpression)) throw error;
        failures.add(error.message);
        return { value: match[0] };
      });
      if (!resolved) continue;
      out += `${text.slice(last, match.index)}\uE000${values.push(resolved.value) - 1}\uE001`;
      last = match.index + match[0].length;
    }
    return out + text.slice(last);
  };
  // `inData`: inside a request's or response's body, where null is a value.
  const walk = async (value: any, inData: boolean, skip?: Set<string>): Promise<void> => {
    for (const key of Object.keys(value)) {
      if (skip?.has(key) || key === "__proto__" || key === "constructor" || key === "prototype") continue;
      const child = value[key];
      if (typeof child === "string") {
        if (child.includes("{{")) value[key] = await hold(child, inData || key === "body");
      } else if (child && typeof child === "object") await walk(child, inData || key === "body");
    }
  };
  await walk(step, false, NOT_FIELDS);
  const restore = (value: any): void => {
    if (!values.length || !value || typeof value !== "object") return;
    for (const key of Object.keys(value)) {
      if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
      const whole = wholeMarker(value[key]);
      // A copy, so the action can't change the earlier step's outputs.
      if (whole !== undefined) value[key] = typeof values[whole] === "object" ? JSON.parse(JSON.stringify(values[whole])) : values[whole];
      else if (typeof value[key] === "string") value[key] = value[key].replace(MARKER, (marker: string, i: string) => (Number(i) < values.length ? asText(values[Number(i)]) : marker));
      else restore(value[key]);
    }
  };
  return { failures, restore, isExpression: (value: any) => wholeMarker(value) !== undefined };
}

// Resolve a step's expressions, substitute its variables, and make it effective.
// Returns the step. Throws when an expression can't be resolved, so the action
// never runs with its text.
async function prepareStep(step: any, context: StepContext = {}): Promise<any> {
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
  // `variables` resolve after the action, so its expressions wait as authored.
  const variables = Object.entries(step?.variables ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === "string");
  const kinds = new Map(variables.map(([key, authored]) => [key, variableKind(authored)]));
  const heldVariables = variables.filter(([key]) => kinds.get(key) !== "text");
  for (const [key] of heldVariables) step.variables[key] = "";
  if (step) variableKinds.set(step, kinds);
  let expressions: Awaited<ReturnType<typeof holdExpressions>> | undefined;
  // A live shell expands its own variables (ADR 01265). replaceEnvs still
  // walks these fields, which registers what it substitutes for masking, and
  // then they get their authored text back.
  const liveShellFields: [any, string, any][] = [];
  try {
    expressions = await holdExpressions(step, context);
    for (const action of ["runShell", "runCode"]) {
      const payload = step?.[action];
      if (payload && typeof payload === "object" && payload.surface !== undefined) {
        for (const key of ["command", "args", "code"]) {
          if (key in payload) liveShellFields.push([payload, key, structuredClone(payload[key])]);
        }
      }
    }
    noteBodyVariables(step, expressions.isExpression);
    step = replaceEnvs(step);
  } finally {
    for (const [owner, key, authored] of liveShellFields) owner[key] = authored;
    expressions?.restore(step);
    for (const [key, authored] of heldVariables) step.variables[key] = authored;
    for (const [owner, key, condition] of conditions) owner[key] = condition;
  }
  // Not a redundant re-validation. validate() leaves a whole-variable value such
  // as "goTo": "$URL" as authored, so this pass normalizes it now that it's
  // substituted. It also normalizes the authored steps getRunner() callers pass.
  useEffectiveStep(step, { substituted: true });
  if (expressions?.failures.size) throw new Error([...expressions.failures].join(" "));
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
  steps,
  host = getHost(),
}: {
  config?: any;
  step: any;
  actionResult: any;
  metaValues?: any;
  platform?: string;
  /** Each completed step's outputs, by `stepId`. */
  steps?: StepContext["steps"];
  host?: Host;
}): Promise<any> {
  // Evaluate author-written custom assertions (`step.assertions`). Strictly
  // additive: with no usable `assertions` field this is a no-op and the
  // actionResult is byte-identical. Folds custom records into
  // actionResult.assertions and re-rolls actionResult.status. See
  // evaluateCustomAssertions for the execution-error -> SKIPPED and
  // implicit-FAIL short-circuit semantics.
  if (step.assertions && actionResult) {
    // A step run on its own, through `getRunner()`, has no other steps to read,
    // so a `$$steps.*` assertion fails. Say why.
    if (!steps && customAssertionsReferenceSteps(step)) {
      log(
        config,
        "warning",
        `Step \`${step.stepId || "(unnamed)"}\` has an assertion that reads \`$$steps.*\`, but it ran on its own, with no other steps. The assertion fails.`
      );
    }
    await evaluateCustomAssertions({
      step,
      actionResult,
      platform,
      steps,
    });
  }

  // If variables are defined, resolve and set them
  if (step.variables) {
    const context = { ...metaValues, platform, steps: steps ?? {}, ...actionResult.outputs };
    const kinds = variableKinds.get(step);
    const resolve = (key: string, value: any) => {
      const kind = typeof value === "string" ? kinds?.get(key) : undefined;
      if (kind === "template") return resolveVariableTemplate(value, context);
      if (kind === "call") return resolveVariableCall(value, context);
      if (kind === "text") return replaceMetaValues(value, context);
      return resolveExpressionOrThrow({ expression: value, context });
    };
    await Promise.all(
      Object.keys(step.variables).map(async (key: string) => {
        // A missing value stays literal outside `{{...}}`. Anything else that has
        // no result fails the step, so later steps don't run with its text.
        try {
          // String(), as process.env stores every value.
          host.env[key] = String(await resolve(key, step.variables[key]));
          // Masked from here on when the run references it (ADR 01178).
          registerExport(key, host.env[key]);
        } catch (error: any) {
          const unresolved = error instanceof UnresolvedExpression;
          // An action that didn't run has no outputs to read, and that isn't a failure.
          if (unresolved && actionResult.status === "SKIPPED") return;
          // An earlier failure is the one that matters to the reader.
          if (actionResult.status !== "FAIL") {
            actionResult.description = unresolved
              ? `Couldn't set variable ${key} from \`${error.text}\`: ${error.reason}`
              : `Couldn't set variable ${key}: ${error.message}`;
          }
          actionResult.status = "FAIL";
        }
      })
    );
  }
  return actionResult;
}
