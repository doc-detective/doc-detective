// Dynamic routing: the cohesive home for the routing/condition primitives of the
// dynamic-routing feature — `buildConditionContext`, the implicit/custom
// assertion evaluators, and `evaluateGuard` for conditional execution. These are
// wired into the runner (custom assertions in runStep; step-level guard `if` in
// the runContext step loop). Later phases will add `resolveRoute` /
// `nextRetryDelay` here for routing handlers and retries.

import { evaluateAssertion } from "./expressions.js";
import { replaceEnvs, rollUpAssertions } from "./portable/helpers.js";
import { getHost } from "./portable/host.js";

/**
 * Shape of a single prior step's recorded data, addressed by stepId.
 */
interface StepContextEntry {
  outputs?: any;
}

/**
 * Inputs for building a condition-evaluation context.
 */
interface BuildConditionContextArgs {
  /**
   * The already-mapped platform value ("linux" | "mac" | "windows"), i.e. the
   * same value runtime code stores on `context.platform` (via platformMap).
   */
  platform?: string;
  /** The CURRENT step's outputs object (e.g. { exitCode, stdio, response }). */
  outputs?: any;
  /** Map of prior steps' data keyed by author-set stepId: { [stepId]: { outputs } }. */
  steps?: Record<string, StepContextEntry>;
}

/**
 * The object that conditions / assertions are evaluated against. The locked
 * `$$` meta-value namespace resolves against this:
 *   - `$$platform`              -> `platform`
 *   - `$$outputs.*`             -> `outputs.*`
 *   - `$$steps.<stepId>.outputs.*` -> `steps[stepId].outputs.*`
 */
interface ConditionContext {
  platform: string | undefined;
  outputs: any;
  steps: Record<string, StepContextEntry>;
}

/**
 * Builds the context object a condition/assertion is evaluated against.
 *
 * Tiny and defensive: missing/undefined `outputs` or `steps` default to `{}` so
 * a condition that references a not-yet-run step (or an absent output) resolves
 * to `undefined` and the condition fails CLOSED via `evaluateAssertion` rather
 * than throwing.
 *
 * @param args - Optional `{ platform, outputs, steps }`.
 * @returns `{ platform, outputs, steps }` ready for `evaluateAssertion`.
 */
function buildConditionContext(
  args: BuildConditionContextArgs = {}
): ConditionContext {
  const { platform, outputs, steps } = args || {};
  return {
    platform,
    outputs: outputs ?? {},
    steps: steps ?? {},
  };
}

/**
 * A single applicable implicit-assertion spec: a `$$` runtime expression plus
 * the severity to record when it evaluates false. `severity` defaults to
 * "fail" when omitted.
 */
interface ImplicitAssertionSpec {
  statement: string;
  severity?: "fail" | "warning";
  /** Record SKIPPED without evaluating, and without short-circuiting later specs. */
  skip?: true;
}

/**
 * One emitted assertion record. `statement` is the runtime expression that was
 * (or would have been) evaluated. Under the unified model `expected`/`actual`
 * are vestigial and omitted here. `source` distinguishes engine-emitted
 * ("implicit") records from author-written ("custom") `step.assertions`.
 */
interface ImplicitAssertionRecord {
  statement: string;
  source: "implicit" | "custom";
  result: "PASS" | "FAIL" | "WARNING" | "SKIPPED";
  /** Set on a check skipped because it couldn't run here (a `skip` spec), never on a short-circuit. */
  unavailable?: true;
}

/**
 * Options for the shared evaluator. Defaults reproduce the original
 * implicit-only behavior so the 8 existing call sites are untouched.
 */
interface EvaluateAssertionsOptions {
  /** Stamped onto every emitted record's `source`. Defaults to "implicit". */
  source?: "implicit" | "custom";
  /**
   * When true, the evaluator starts in the short-circuited state: the FIRST
   * spec (and every later one) is recorded SKIPPED without evaluation. Used by
   * custom assertions to CONTINUE an implicit short-circuit — when an implicit
   * check already FAILed, the custom checks are not meaningful to assert on.
   */
  startFailed?: boolean;
}

/**
 * Evaluate an ordered list of APPLICABLE implicit-assertion specs against a
 * condition context, in order, through the shared `evaluateAssertion` engine.
 *
 * Short-circuit semantics: once any spec evaluates to FAIL, every later spec is
 * recorded as SKIPPED (not evaluated) — its inputs may no longer be meaningful.
 * A false WARNING-severity spec records WARNING and does NOT short-circuit. The
 * step status is the FAIL > WARNING > SKIPPED > PASS roll-up (empty -> PASS).
 *
 * @param specs - Ordered, already-applicable specs.
 * @param context - A `buildConditionContext(...)` output.
 * @param options - Optional `{ source, startFailed }` (see
 *   `EvaluateAssertionsOptions`). Defaults reproduce implicit-only behavior.
 * @returns `{ assertions, status }`.
 */
async function evaluateImplicitAssertions(
  specs: ImplicitAssertionSpec[],
  context: ConditionContext,
  options: EvaluateAssertionsOptions = {}
): Promise<{ assertions: ImplicitAssertionRecord[]; status: string }> {
  const source = options.source ?? "implicit";
  const records: ImplicitAssertionRecord[] = [];
  let failed = options.startFailed === true;

  for (const spec of specs) {
    if (failed || spec.skip) {
      // A check that couldn't run, such as a semantic match with no model
      // (ADR 01312), or a short-circuit: an earlier assertion FAILed (or the chain was started in
      // the failed state), so this applicable check is not evaluated — report
      // it as SKIPPED.
      records.push({
        statement: spec.statement,
        source,
        result: "SKIPPED",
        ...(!failed && spec.skip ? { unavailable: true as const } : {}),
      });
      continue;
    }

    // Bind `$VAR` as data, as guards do (ADR 01264). The record keeps the
    // authored statement, so a variable's value never reaches the report.
    const env: Record<string, string> = Object.create(null);
    const ok = await evaluateAssertion(bindGuardEnvs(spec.statement, env), {
      ...context,
      env,
    });
    let result: ImplicitAssertionRecord["result"];
    if (ok) {
      result = "PASS";
    } else if (spec.severity === "warning") {
      result = "WARNING";
    } else {
      result = "FAIL";
    }
    if (result === "FAIL") failed = true;
    records.push({ statement: spec.statement, source, result });
  }

  return { assertions: records, status: rollUpAssertions(records) };
}

/**
 * The CURRENT step as seen by the custom-assertion helper. Only `assertions` is
 * read here; it is the author condition form (string | string[]). An
 * array-of-objects (the report shape) is tolerated by the type but ignored at
 * runtime — it is not author input.
 */
interface CustomAssertionStep {
  assertions?: string | string[] | unknown[];
}

/**
 * The action's result the helper folds custom records into (and mutates).
 * `status` is the rolled-up verdict; `assertions` holds any prior (implicit)
 * records; `outputs` is the per-action computed-output bag conditions read.
 */
interface CustomAssertionActionResult {
  status: string;
  assertions?: ImplicitAssertionRecord[];
  outputs?: any;
  [key: string]: any;
}

/**
 * Evaluate the author-written `step.assertions` (the "custom" condition form)
 * AFTER an action has run, folding the results into `actionResult`.
 *
 * This is the runner-facing helper for custom assertions. It is strictly
 * additive: a step with no usable `assertions` field is left byte-identical.
 *
 * Contract:
 *   - Only the condition form is evaluated: a string or an array of strings
 *     (AND across the array). An array-of-objects (the report shape) is IGNORED
 *     — it is not author input.
 *   - Custom assertions are EVALUATED (and the status re-rolled) ONLY when the
 *     action's status is PASS or WARNING. For ANY other status (FAIL for any
 *     reason — execution error, an implicit FAIL record, etc. — or SKIPPED) the
 *     custom checks are emitted as SKIPPED, NOT evaluated, and the action's
 *     original status is PRESERVED (no re-roll). This guarantees custom
 *     assertions can only ADD a failure to a passing/warning step, never
 *     rescue/upgrade a failing or skipped one.
 *   - Custom assertions are FAIL-only (no WARNING). An unresolvable `$$` fails
 *     closed to FAIL (via `evaluateAssertion`).
 *   - Custom records are appended to `actionResult.assertions` and, when
 *     evaluated, `actionResult.status` is re-rolled across ALL records.
 *
 * Cross-step `$$steps.*` in custom assertions is DEFERRED: `steps` is passed as
 * `{}` here (resolution would fail closed to FAIL today).
 *
 * @param args - `{ step, actionResult, platform }`. `platform` is the mapped
 *   `context.platform` value (or undefined).
 * @returns The same (mutated) `actionResult`, for convenience.
 */
async function evaluateCustomAssertions(args: {
  step?: CustomAssertionStep;
  actionResult?: CustomAssertionActionResult;
  platform?: string;
}): Promise<CustomAssertionActionResult | undefined> {
  const { step, actionResult, platform } = args;
  if (!step || !actionResult) return actionResult;

  // Normalize the author condition form. Only string | string[] is user input;
  // an array-of-objects is the report shape, which fails below.
  const raw = step.assertions;
  let statements: string[] | null = null;
  if (typeof raw === "string") {
    statements = [raw];
  } else if (
    Array.isArray(raw) &&
    raw.length > 0 &&
    raw.every((s) => typeof s === "string")
  ) {
    statements = raw as string[];
  }
  // The report's own shape validates, but it holds results, not checks. Passing
  // it through would silently run nothing.
  if (Array.isArray(raw) && raw.length > 0 && !statements) {
    if (actionResult.status !== "FAIL") {
      actionResult.status = "FAIL";
      actionResult.description =
        "Step assertions must be strings. This step's assertions are objects, so they can't run.";
    }
    return actionResult;
  }
  if (!statements || statements.length === 0) return actionResult;

  const existing: ImplicitAssertionRecord[] = Array.isArray(
    actionResult.assertions
  )
    ? actionResult.assertions
    : [];

  const specs: ImplicitAssertionSpec[] = statements.map((statement) => ({
    statement,
    severity: "fail",
  }));

  // Custom assertions may only ADD a failure to a passing/warning step. For any
  // other status (FAIL for any reason — execution error or an existing implicit
  // FAIL record — or SKIPPED) there is nothing meaningful to assert on: emit
  // SKIPPED custom records and PRESERVE the original status (no re-roll, which
  // could otherwise upgrade a FAIL to PASS or flip a SKIPPED).
  if (actionResult.status !== "PASS" && actionResult.status !== "WARNING") {
    const customRecords: ImplicitAssertionRecord[] = specs.map((spec) => ({
      statement: spec.statement,
      source: "custom",
      result: "SKIPPED",
    }));
    actionResult.assertions = [...existing, ...customRecords];
    return actionResult;
  }

  const ctx = buildConditionContext({
    platform,
    outputs: actionResult.outputs,
    steps: {},
  });
  const { assertions: customRecords } = await evaluateImplicitAssertions(
    specs,
    ctx,
    { source: "custom" }
  );

  actionResult.assertions = [...existing, ...customRecords];
  actionResult.status = rollUpAssertions(actionResult.assertions);
  return actionResult;
}

/**
 * The author form of a guard `if`: a single condition string, or an array of
 * condition strings that are AND-ed together (all must be truthy).
 */
type GuardCondition = string | string[];

/**
 * Bind `$VAR` environment variables in a guard condition as data (ADR 01264).
 * Guards run before `runStep`'s own substitution, so without this a value
 * exported by an earlier test's `variables` could never gate a later spec,
 * test, step, or routing entry.
 *
 * A set `$NAME` that stands alone, bare or as a whole quoted literal
 * (`"$NAME"`), becomes the `$$env.NAME` reference, and its value goes into
 * `env`. The evaluator then inserts it as an escaped string literal, like any
 * `$$` value, so a value from an external lookup can never become code. A
 * `$NAME` inside a larger string literal, an unset variable, and the `$name` of
 * a `$$name` expression stay as written. A bare unset `$NAME` is an undefined
 * name, so the condition is false; quoted, it's compared as literal text.
 * `replaceEnvs` reads each value, so it's masked in output like any other
 * substitution.
 */
function bindGuardEnvs(condition: string, env: Record<string, string>): string {
  const processEnv = getHost().env;
  const bind = (name: string): boolean => {
    if (!Object.hasOwn(processEnv, name)) return false;
    // `replaceEnvs` leaves an empty value unsubstituted; bind it as "".
    let value: any;
    try {
      value = processEnv[name] === "" ? "" : replaceEnvs(`$${name}`);
    } catch {
      // A value that references itself, directly or through others, expands
      // without end. Leave it unbound, so the condition fails closed.
      return false;
    }
    // `replaceEnvs` parses "null" to null; bind it back as text.
    if (value === null) {
      env[name] = "null";
      return true;
    }
    if (typeof value !== "string") return false;
    env[name] = value;
    return true;
  };
  let out = "";
  let i = 0;
  while (i < condition.length) {
    const ch = condition[i];
    if (ch === '"' || ch === "'" || ch === "`") {
      // A string literal: bind it only when it's exactly `"$NAME"`.
      let j = i + 1;
      while (j < condition.length && condition[j] !== ch) {
        j += condition[j] === "\\" ? 2 : 1;
      }
      // An unclosed quote never binds.
      const whole = j < condition.length ? /^\$([a-zA-Z0-9_]+)$/.exec(condition.slice(i + 1, j)) : null;
      // Only an unset name stays literal text. A set one that can't bind (a
      // JSON object or array, or a value that expands without end) stays an
      // unresolved reference, so the condition fails closed.
      if (whole) bind(whole[1]);
      out += whole && Object.hasOwn(processEnv, whole[1])
        ? `$$env.${whole[1]}`
        : condition.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (ch === "$" && condition[i + 1] === "$") {
      out += "$$";
      i += 2;
      continue;
    }
    if (ch === "$") {
      const bare = /^\$([a-zA-Z0-9_]+)(?![a-zA-Z0-9_$])/.exec(condition.slice(i));
      if (bare) {
        // An unbound name (unset, or a JSON object) stays an unresolved
        // `$$env` reference, so the condition fails closed even when a word
        // operator would otherwise quote it as text.
        bind(bare[1]);
        out += `$$env.${bare[1]}`;
        i += bare[0].length;
        continue;
      }
    }
    out += ch;
    i++;
  }
  return out;
}

/**
 * Evaluate a guard `if` against a condition context.
 *
 * Used at spec, test, and step scope. The guard decides whether the unit runs
 * at all (it is evaluated BEFORE the unit). Semantics:
 *   - `undefined`/empty (no usable conditions) -> `true` (guard absent; run).
 *   - A single string -> the truthiness of that one condition.
 *   - An array of strings -> AND across all of them: `true` only if EVERY
 *     condition is truthy. Evaluation short-circuits on the first falsy one.
 *   - Each condition is evaluated through `evaluateAssertion`, which fails
 *     CLOSED: an unresolvable `$$` reference resolves to `false` (so a guard
 *     that references a not-yet-available value blocks the unit rather than
 *     throwing).
 *
 * Non-string array entries are ignored (filtered out), and string entries are
 * trimmed with empty/whitespace-only ones dropped — only non-empty string
 * conditions are author input. If normalization leaves no conditions, the
 * guard is treated as absent (`true`). So `""`, `"   "`, and `["", "  "]` all
 * mean "guard absent", not "a falsy condition".
 *
 * @param ifValue - The author `if` value (`string | string[]` or undefined).
 * @param context - A `buildConditionContext(...)` output.
 * @returns `true` if the unit should run, `false` if it should be skipped.
 */
async function evaluateGuard(
  ifValue: GuardCondition | undefined | null,
  context: ConditionContext
): Promise<boolean> {
  // Normalize to a string array; drop anything that isn't a string, then trim
  // and drop empty/whitespace-only entries (an empty condition is "no
  // condition", not a falsy one — treat it as guard-absent).
  let raw: string[];
  if (typeof ifValue === "string") {
    raw = [ifValue];
  } else if (Array.isArray(ifValue)) {
    raw = ifValue.filter((c): c is string => typeof c === "string");
  } else {
    raw = [];
  }
  const env: Record<string, string> = Object.create(null);
  const conditions = raw
    .map((c) => bindGuardEnvs(c.trim(), env))
    .filter((c) => c.length > 0);

  // No usable conditions -> guard absent -> run.
  if (conditions.length === 0) return true;

  // AND across all conditions; short-circuit on the first falsy one.
  for (const condition of conditions) {
    const ok = await evaluateAssertion(condition, { ...context, env });
    if (!ok) return false;
  }
  return true;
}

/**
 * Authoring-time detector: does a guard `if` value reference `$$steps.*`?
 *
 * `$$steps.<id>.outputs.*` is only populated at STEP scope (the per-step
 * accumulator in `runContext`). A spec- or test-level guard that references it
 * resolves against an empty `steps` map and fails closed — so the unit is
 * always skipped. Callers use this to emit an authoring warning rather than
 * letting the misuse silently swallow the unit. Non-string entries are ignored.
 *
 * @param ifValue - The author `if` value (`string | string[]` or undefined).
 * @returns `true` if any string condition references `$$steps.`.
 */
function guardReferencesSteps(
  ifValue: GuardCondition | undefined | null
): boolean {
  const conditions =
    typeof ifValue === "string"
      ? [ifValue]
      : Array.isArray(ifValue)
        ? ifValue
        : [];
  return conditions.some(
    (c) => typeof c === "string" && c.includes("$$steps.")
  );
}

/**
 * Whether a guard reads an environment variable (`$NAME`, not `$$meta`). Such a
 * test guard is checked when the test starts, so it sees variables that
 * earlier work (a `beforeAll` spec) set.
 */
function guardReferencesEnv(
  ifValue: GuardCondition | undefined | null
): boolean {
  const conditions = typeof ifValue === "string" ? [ifValue] : Array.isArray(ifValue) ? ifValue : [];
  return conditions.some(
    (c) => typeof c === "string" && /(^|[^$])\$[a-zA-Z0-9_]/.test(c)
  );
}

/**
 * Authoring-time detector: does a step's custom `assertions` reference
 * `$$steps.*`?
 *
 * Parity sibling of `guardReferencesSteps`. `evaluateCustomAssertions`
 * evaluates custom assertions with `steps: {}` (cross-step `$$steps.*` is
 * deferred), so any `$$steps.*` reference resolves against an empty map and
 * fails closed — turning a passing step into a FAIL with no explanation.
 * Callers use this to emit an authoring warning instead of letting the misuse
 * silently fail the step. Only the author string form (`string | string[]`) is
 * inspected; the report shape (array of objects) is ignored.
 *
 * @param step - The step whose `assertions` field is inspected.
 * @returns `true` if any string assertion references `$$steps.`.
 */
function customAssertionsReferenceSteps(
  step: { assertions?: unknown } | undefined | null
): boolean {
  const raw = step?.assertions;
  const statements =
    typeof raw === "string"
      ? [raw]
      : Array.isArray(raw)
        ? raw
        : [];
  return statements.some(
    (s) => typeof s === "string" && s.includes("$$steps.")
  );
}

/**
 * A step's result status, used to select the matching routing handler.
 */
type StepRoutingStatus = "PASS" | "FAIL" | "WARNING" | "SKIPPED";

/**
 * A retry spec as authored on a routing entry.
 */
interface RetrySpec {
  limit: number;
  delay?: number;
  backoff?: "fixed" | "exponential";
}

/**
 * The control-flow decision produced by resolving a step's routing handler.
 * `continue` runs the next step; `stop` halts the unit at the given scope;
 * `retry` re-runs the step (the runtime loops, then re-resolves with
 * `skipRetry` to get the terminal decision); `goToStep` jumps execution to the
 * step with the given stepId; `goToTest` jumps execution to the test with the
 * given testId. The schema allows each action only at the scope that performs
 * it (ADR 01168).
 */
type RoutingDecision =
  | { action: "continue" }
  | { action: "stop"; scope: "test" | "spec" }
  | {
      action: "retry";
      limit: number;
      delay: number;
      backoff: "fixed" | "exponential";
    }
  | { action: "goToStep"; stepId: string }
  | { action: "goToTest"; testId: string };

// One routing entry as authored: an optional `if` selector plus exactly one
// action. Each scope allows only the actions it performs (ADR 01168).
interface StepRoutingEntry {
  if?: GuardCondition;
  continue?: true;
  stop?: "test";
  retry?: RetrySpec;
  goToStep?: string;
}

interface TestRoutingEntry {
  if?: GuardCondition;
  continue?: true;
  stop?: "test" | "spec";
  goToTest?: string;
}

// The handler key and default decision for each result status. Defaults
// reproduce today's hardcoded behavior exactly: a FAIL stops the test, every
// other status continues — so a step with no routing fields is byte-identical
// to the pre-routing runner.
const ROUTING_BY_STATUS: Record<
  StepRoutingStatus,
  { key: "onPass" | "onFail" | "onWarning" | "onSkip"; default: RoutingDecision }
> = {
  PASS: { key: "onPass", default: { action: "continue" } },
  FAIL: { key: "onFail", default: { action: "stop", scope: "test" } },
  WARNING: { key: "onWarning", default: { action: "continue" } },
  SKIPPED: { key: "onSkip", default: { action: "continue" } },
};

/**
 * Resolve a step's routing handler for a given result status into a
 * control-flow decision.
 *
 * Selects the handler array for the status (`onPass`/`onFail`/`onWarning`/
 * `onSkip`), then returns the FIRST entry whose `if` selector matches (an entry
 * with no `if` always matches; `if` is evaluated by `evaluateGuard`, which AND-s
 * an array and fails CLOSED). The matched entry maps to a decision:
 *   - `{ continue: true }` -> `{ action: "continue" }`
 *   - `{ stop: <scope> }`  -> `{ action: "stop", scope }`
 *   - `{ retry: {...} }`   -> `{ action: "retry", limit, delay, backoff }`
 *                             (delay defaults to 0, backoff to "fixed")
 *   - `{ goToStep: <id> }` -> `{ action: "goToStep", stepId }`
 * The step schema rejects every other action (ADR 01168).
 *
 * If the handler is absent/empty or no entry matches, the status DEFAULT is
 * returned. Defaults reproduce today's behavior (FAIL stops the test; PASS,
 * WARNING, and SKIPPED continue), so an unrouted step is byte-identical to the
 * pre-routing runner. flow != verdict: this only chooses control flow, never
 * the step's result.
 *
 * `skipRetry` makes a matched `retry` entry behave as a non-match (skip to the
 * next entry / fall to the default). The runtime uses it once retries are
 * exhausted to find the terminal action — so `onFail:[{retry},{continue}]`
 * means "retry, then continue", and `onFail:[{retry}]` means "retry, then the
 * default (stop)".
 *
 * @param args.status - The step's result status.
 * @param args.step - The step (read for `onPass`/`onFail`/`onWarning`/`onSkip`).
 * @param args.context - A `buildConditionContext(...)` output for `if` selectors.
 * @param args.skipRetry - Treat `retry` entries as non-matching (post-exhaustion).
 * @returns The control-flow decision.
 */
async function resolveStepRouting(args: {
  status: StepRoutingStatus;
  step: {
    onPass?: StepRoutingEntry[];
    onFail?: StepRoutingEntry[];
    onWarning?: StepRoutingEntry[];
    onSkip?: StepRoutingEntry[];
  };
  context: ConditionContext;
  skipRetry?: boolean;
}): Promise<RoutingDecision> {
  const { status, step, context, skipRetry } = args;
  const config = ROUTING_BY_STATUS[status];
  // An unknown status has no handler family; default to continue (never halt
  // execution on a status we don't understand). runStep only emits the four
  // known statuses today, so this is defensive.
  if (!config) return { action: "continue" };
  const { key, default: fallback } = config;
  const handlers = step?.[key];
  if (!Array.isArray(handlers) || handlers.length === 0) return fallback;

  for (const entry of handlers) {
    if (!entry || typeof entry !== "object") continue;
    const isRetry = entry.retry != null && typeof entry.retry === "object";
    // When re-resolving after retries are exhausted, a retry entry is treated
    // as a non-match so resolution can fall to a later entry or the default.
    if (skipRetry && isRetry) continue;
    // An entry with no `if` always matches; otherwise it matches when its
    // condition(s) evaluate truthy (evaluateGuard: absent -> true, array ->
    // AND, fails closed).
    const matches =
      entry.if === undefined || (await evaluateGuard(entry.if, context));
    if (!matches) continue;

    if (entry.continue === true) return { action: "continue" };
    if (typeof entry.stop === "string") {
      return { action: "stop", scope: entry.stop };
    }
    if (isRetry) {
      const retry = entry.retry as RetrySpec;
      return {
        action: "retry",
        limit: retry.limit,
        delay: retry.delay ?? 0,
        backoff: retry.backoff ?? "fixed",
      };
    }
    if (typeof entry.goToStep === "string" && entry.goToStep.trim() !== "") {
      // Return the trimmed id so `goToStep: "target "` matches the step `target`
      // rather than failing as an unknown target on incidental whitespace.
      // The schema's `\S` pattern rules out whitespace-only ids, so the trim
      // never empties it. A stepId that itself ends in whitespace can't be a
      // target, a trade made for the common case.
      return { action: "goToStep", stepId: entry.goToStep.trim() };
    }
  }
  // No entry matched.
  return fallback;
}

/**
 * Resolve a TEST's routing handler for a given rolled-up status into a
 * control-flow decision, used by the routed-spec sequencer to decide what
 * happens AFTER a test finishes.
 *
 * Mirrors `resolveStepRouting` but reads the test's `onPass`/`onFail`/
 * `onWarning`/`onSkip` handlers and the test's rolled-up status, and uses the
 * same `ROUTING_BY_STATUS` defaults (FAIL -> stop(test); PASS/WARNING/SKIPPED ->
 * continue). The selector context is a `buildConditionContext(...)` output; only
 * `$$platform` is meaningful at test scope (tests aren't sequenced relative to
 * each other, so cross-test `$$outputs`/`$$steps` carry no data).
 *
 * Action mapping at test scope:
 *   - `{ continue: true }` -> `{ action: "continue" }`
 *   - `{ stop: <scope> }`  -> `{ action: "stop", scope }`
 *       The sequencer interprets these scopes: `stop:test` is a NO-OP (the test
 *       already finished), and `stop:spec` stops the spec's remaining tests.
 *   - `{ goToTest: <id> }` -> `{ action: "goToTest", testId }` (trimmed). The
 *       sequencer jumps to that test within the spec (unknown target -> a FAIL
 *       marker + stop, bounded by a per-spec visit cap).
 * The test schema rejects every other action (ADR 01168).
 *
 * If the handler is absent/empty or no entry matches, the status DEFAULT is
 * returned, so a test with no routing fields resolves to the same decision the
 * pre-routing flat pool implied. flow != verdict: this only chooses control
 * flow, never the test's result.
 *
 * @param args.status - The test's rolled-up result status.
 * @param args.test - The test (read for `onPass`/`onFail`/`onWarning`/`onSkip`).
 * @param args.context - A `buildConditionContext(...)` output for `if` selectors.
 * @returns The control-flow decision.
 */
async function resolveTestRouting(args: {
  status: StepRoutingStatus;
  test: {
    onPass?: TestRoutingEntry[];
    onFail?: TestRoutingEntry[];
    onWarning?: TestRoutingEntry[];
    onSkip?: TestRoutingEntry[];
  };
  context: ConditionContext;
}): Promise<RoutingDecision> {
  const { status, test, context } = args;
  const config = ROUTING_BY_STATUS[status];
  // An unknown status has no handler family; default to continue (never halt the
  // spec on a status we don't understand). Defensive — tests roll up to one of
  // the four known statuses today.
  if (!config) return { action: "continue" };
  const { key, default: fallback } = config;
  const handlers = test?.[key];
  if (!Array.isArray(handlers) || handlers.length === 0) return fallback;

  for (const entry of handlers) {
    if (!entry || typeof entry !== "object") continue;
    // An entry with no `if` always matches; otherwise it matches when its
    // condition(s) evaluate truthy (evaluateGuard: absent -> true, array ->
    // AND, fails closed).
    const matches =
      entry.if === undefined || (await evaluateGuard(entry.if, context));
    if (!matches) continue;

    if (entry.continue === true) return { action: "continue" };
    if (typeof entry.stop === "string") {
      return { action: "stop", scope: entry.stop };
    }
    if (typeof entry.goToTest === "string" && entry.goToTest.trim() !== "") {
      // Trimmed for the same reasons as goToStep in resolveStepRouting.
      return { action: "goToTest", testId: entry.goToTest.trim() };
    }
  }
  // No entry matched.
  return fallback;
}

// The largest retry wait we will actually sleep, mirroring the schema's
// `retry.delay` maximum. Caps an exponential series so it can't exceed
// setTimeout's 2^31-1 ms range (beyond which Node clamps to 1ms, silently
// turning a long wait into a near-instant re-run).
const MAX_RETRY_DELAY_MS = 3_600_000;

/**
 * The wait (ms) before a retry attempt. `retryIndex` is 0-based (0 = first
 * retry). `fixed` backoff waits `delay` every time; `exponential` waits
 * `delay * 2^retryIndex`. Returns 0 when delay is 0/undefined, and never
 * exceeds `MAX_RETRY_DELAY_MS`.
 *
 * @param delay - Base delay in milliseconds.
 * @param backoff - `"fixed"` or `"exponential"`.
 * @param retryIndex - 0-based retry index.
 * @returns The wait in milliseconds (0 .. MAX_RETRY_DELAY_MS).
 */
function computeRetryDelay(
  delay: number | undefined,
  backoff: "fixed" | "exponential",
  retryIndex: number
): number {
  if (!delay || delay <= 0) return 0;
  const raw =
    backoff === "exponential" ? delay * Math.pow(2, retryIndex) : delay;
  return Math.min(raw, MAX_RETRY_DELAY_MS);
}

export {
  buildConditionContext,
  evaluateImplicitAssertions,
  evaluateCustomAssertions,
  evaluateGuard,
  guardReferencesSteps,
  guardReferencesEnv,
  customAssertionsReferenceSteps,
  resolveStepRouting,
  resolveTestRouting,
  computeRetryDelay,
};
export type {
  BuildConditionContextArgs,
  ConditionContext,
  StepContextEntry,
  ImplicitAssertionSpec,
  ImplicitAssertionRecord,
  EvaluateAssertionsOptions,
  CustomAssertionStep,
  CustomAssertionActionResult,
  GuardCondition,
  StepRoutingStatus,
  RoutingDecision,
  StepRoutingEntry,
  TestRoutingEntry,
  RetrySpec,
};
