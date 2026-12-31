import { log, replaceEnvs } from "./portable/helpers.js";
import { getHost } from "./portable/host.js";
import { AUTHORED, interpretExpression, type Operands, UnsupportedExpression } from "./portable/interpretExpression.js";
// const { JSONPath } = require("jsonpath-plus");
// const xpath = require("xpath");
// const { DOMParser } = require("xmldom");
import jq from "jq-web";
import { registerEnvValue } from "./masking.js";
import { totp, waitForFreshTotpWindow } from "./totp.js";

/**
 * Shared pattern source for a $$ meta-value token (the part after "$$"),
 * with an optional trailing JSON pointer (#/...). Used by BOTH replaceMetaValues
 * and hasUnresolvedMetaReference so the two regexes can never drift.
 *
 * The token character class is [\w.\[\]\-~] = [A-Za-z0-9_.\[\]\-~]. The `-` and
 * `~` are included so DEFAULT stepIds resolve: a default stepId is the
 * UUID/`testId~sHASH` form, which is hyphenated and may contain "~". With the
 * old `\w`-only class, a token like `$$steps.my-test~s3f2a-1.outputs.exitCode`
 * matched only up to the first `-`, breaking resolution. The `-` is placed at
 * the END of the class so it is a literal, not a range.
 *
 * Edge note: because `-` is now a valid token char, a spaced subtraction like
 * `$$x - 1` is unaffected (the space separates `-` from the token, so only
 * `$$x` is captured). But `$$x-1` (no spaces) would now capture `x-1` as the
 * token. This is acceptable: conditions use spaced comparison/word operators,
 * so a token-adjacent `-` is intended to be part of the id, not subtraction.
 */
// What makes a condition more than plain text: a `$$` reference, an operator, or
// a helper call.
const CONDITION_SYNTAX = /\$\$|==|!=|<|>|&&|\|\||!|\b(?:contains|oneOf|matches|jq|extract|totp)\b/;

const META_TOKEN_SOURCE = "\\$\\$([\\w.\\[\\]\\-~]+(?:#\\/[\\w\\/\\[\\]]+)*)";

/**
 * Resolves runtime expressions that may contain meta values and operators.
 * Can handle both standalone expressions and strings with embedded expressions.
 * @param {string} expression - The expression to resolve.
 * @param {object} context - Context object containing meta values.
 * @returns {*} - The resolved value of the expression.
 */
async function resolveExpression({ expression, context, allowOperators = false }: { expression: any; context: any; allowOperators?: boolean }): Promise<any> {
  try {
    return await resolveExpressionOrThrow({ expression, context, allowOperators });
  } catch (error: any) {
    // Back-compat swallow for direct callers. Conditions and step.variables call
    // resolveExpressionOrThrow instead (ADR 01151). For the rest, a malformed/failing expression degrades to its literal input text
    // rather than crashing the step. Logged at "warning" (an intentional swallow,
    // not a surfaced failure). The embedded {{...}} loop does NOT rely on this —
    // it calls resolveExpressionOrThrow directly so it can preserve the author's
    // original {{...}} on failure instead of leaking the internal sub-expression
    // (#423/#424). See adrs/01014-expression-error-contract.md.
    log(
      `Couldn't resolve expression \`${expression}\`: ${error.message}`,
      "warning"
    );
    return expression;
  }
}

/**
 * Core resolver: the real work behind resolveExpression, WITHOUT the back-compat
 * error swallow. Errors that escape evaluateExpression propagate to the caller so
 * structured callers can react. In practice that means an ASYNC operator
 * rejection — a bad jq() query rejects after evaluateExpression's synchronous
 * try/catch has already returned, so the awaiting worker surfaces it. (A
 * SYNCHRONOUS eval error, e.g. a `new Function` SyntaxError, is caught inside
 * evaluateExpression and becomes `undefined`, which does NOT throw here — the
 * embedded loop renders it as an empty string rather than preserving {{...}}.)
 * The public resolveExpression wraps this and swallows for back-compat;
 * resolveEmbeddedExpressions calls it directly so it can preserve the original
 * {{...}} when an async failure propagates.
 * @param {string} expression - The expression to resolve.
 * @param {object} context - Context object containing meta values.
 * @returns {*} - The resolved value of the expression.
 */
async function resolveExpressionOrThrow({ expression, context, allowOperators = false }: { expression: any; context: any; allowOperators?: boolean }): Promise<any> {
  if (typeof expression !== "string") {
    return expression;
  }

  // First check if this is a string with embedded expressions {{...}}
  if (expression.includes("{{") && expression.includes("}}")) {
    return await resolveEmbeddedExpressions(expression, context, allowOperators);
  }

  // For standalone expressions, replace all meta values
  let resolvedExpression = replaceMetaValues(expression, context, allowOperators);

  // An expression with meta values and no operators of its own is data: return
  // what it resolved to. Check the author's expression, not the resolved one,
  // so operator-like text inside a value, such as `(x = 1) == 1` from a step's
  // output or an environment variable, is never compiled and run.
  if (
    resolvedExpression !== expression &&
    !containsOperators(expression, allowOperators)
  ) {
    return resolvedExpression;
  }

  // Evaluate the expression if it contains operators
  if (containsOperators(resolvedExpression, allowOperators)) {
    let evaluatedExpression = await evaluateExpression(
      resolvedExpression,
      context
    );
    // If the evaluated expression is an object, convert it to a string
    if (typeof evaluatedExpression === "object") {
      evaluatedExpression = JSON.stringify(evaluatedExpression);
    }
    return evaluatedExpression;
  }

  return resolvedExpression;
}

/**
 * Replaces all meta values in an expression with their actual values from context.
 * @param {string} expression - The expression containing meta values.
 * @param {object} context - Context object containing meta values.
 * @returns {*} - The expression with meta values replaced.
 */
function replaceMetaValues(expression: string, context: any, allowOperators: boolean = false): any {
  // Regular expression to match meta values with optional JSON pointer.
  // Shares META_TOKEN_SOURCE with hasUnresolvedMetaReference so they can't drift.
  const metaValueRegex = new RegExp(META_TOKEN_SOURCE, "g");

  const hasOperators = containsOperators(expression, allowOperators);

  // One pass over the authored expression: an inserted value is never scanned
  // again, so a value that looks like a `$$` reference can't pull a second
  // value into the code (ADR 01264).
  return expression.replace(metaValueRegex, (...match: any[]) => {
    const metaValuePath = match[1];
    const metaValue = getMetaValue(metaValuePath, context);

    // Replace the meta value in the expression
    if (metaValue !== undefined) {
      let replaceValue;

      if (typeof metaValue === "object") {
        replaceValue = JSON.stringify(metaValue);
      } else if (typeof metaValue === "string" && hasOperators) {
        // Inline ONLY a bare JS literal (a number, or the boolean/null keywords) so
        // numeric/boolean comparison semantics are preserved; quote+escape EVERY other
        // string. Any other string inlined raw (e.g. "O'Reilly", "a@b", "hello world")
        // is mis-parsed by the downstream literal masking and operator rewrites, or is an
        // undefined identifier, so `new Function` throws and the assertion fails closed.
        if (
          !(
            /^-?\d+(?:\.\d+)?$/.test(metaValue) ||
            metaValue === "true" ||
            metaValue === "false" ||
            metaValue === "null"
          )
        ) {
          // Build a JS string literal for `new Function`. Escape backslashes
          // FIRST, then double-quotes, then literal line terminators. Without
          // the \n/\r escapes a multi-line step-output value produces an
          // UNTERMINATED string literal (a SyntaxError), so the evaluator throws
          // and the condition silently fails closed with a confusing error.
          replaceValue = `"${metaValue
            .replace(/\\/g, "\\\\")
            .replace(/"/g, '\\"')
            .replace(/\n/g, "\\n")
            .replace(/\r/g, "\\r")
            .replace(/\u2028/g, "\\u2028")
            .replace(/\u2029/g, "\\u2029")}"`;
        } else {
          replaceValue = metaValue;
        }
      } else {
        replaceValue = metaValue.toString();
      }

      // The function replacer inserts "$" sequences in the value (e.g. "$$foo"
      // or "$&") literally rather than as String.replace patterns.
      return replaceValue;
    }
    return match[0];
  });
}

/**
 * Condition-path helper (Defect B): detects whether an assertion references a
 * meta value ($$token) that does NOT resolve in the given context. This is the
 * fail-closed signal for evaluateAssertion. It detects UNRESOLVED references at
 * resolution time (by re-running the same getMetaValue lookups the resolver
 * uses) instead of scanning the RESOLVED output for /\$\$\w/ — the latter
 * false-positives when a resolved value legitimately contains literal "$$word".
 * This helper lives only on the condition path; the default resolveExpression
 * path (interpolation/variables) still passes unresolved tokens through as
 * literals and must NOT be forced false.
 * @param {string} expression - The raw assertion expression.
 * @param {object} context - Context object containing meta values.
 * @returns {boolean} - True iff some referenced $$token resolved to undefined.
 */
function hasUnresolvedMetaReference(expression: string, context: any): boolean {
  if (typeof expression !== "string") return false;
  // Mask quoted string literals first so a $$token written INSIDE a literal
  // (e.g. `$$a == "$$foo"`) is not mistaken for a real meta reference — those
  // are intentional literals, not lookups. Only $$tokens in the JS skeleton are
  // genuine references whose undefined resolution should fail the condition.
  const skeleton = expression.replace(
    /"[^"\\]*(?:\\.[^"\\]*)*"|'[^'\\]*(?:\\.[^'\\]*)*'/g,
    " "
  );
  const metaValueRegex = new RegExp(META_TOKEN_SOURCE, "g");
  let match;
  while ((match = metaValueRegex.exec(skeleton)) !== null) {
    if (getMetaValue(match[1]!, context) === undefined) {
      return true;
    }
  }
  return false;
}

/**
 * Gets a meta value from the context based on its path and scope.
 * @param {string} path - The path to the meta value.
 * @param {object} context - Context object containing meta values.
 * @returns {*} - The value of the meta value, or undefined if not found.
 */
function getMetaValue(path: string, context: any): any {
  if (!context) {
    return undefined;
  }

  // Handle JSON pointer notation (#/path/to/property)
  const [basePath, jsonPointer] = path.split("#");

  // Replace template variables in the path (e.g., {{id}})
  const resolvedPath = resolvePathTemplateVariables(basePath, context);

  // Get the base value based on path
  let value = getNestedProperty(context, resolvedPath);

  // Apply JSON pointer if present
  if (jsonPointer && value) {
    try {
      const jsonPath = jsonPointer.split("/").filter(Boolean);
      for (const key of jsonPath) {
        value = value[key];
        if (value === undefined) break;
      }
    } catch (error: any) {
      log(
        `Error applying JSON pointer ${jsonPointer} to value: ${error.message}`,
        "error"
      );
    }
  }

  return value;
}

/**
 * Replaces simple template variables (e.g., {{id}}) in a path with their values from context.
 * This is specifically for meta value paths, not for general expression evaluation.
 * @param {string} path - The path containing template variables.
 * @param {object} context - Context object containing variable values.
 * @returns {string} - The path with template variables replaced.
 */
function resolvePathTemplateVariables(path: string, context: any): string {
  const templateRegex = /\{\{(\w+)\}\}/g;
  return path.replace(templateRegex, (match: string, varName: string) => {
    // Resolve path variable values
    if (context && context.id && varName === "id") {
      return context.id;
    }
    // Add other variable resolutions as needed
    return match; // Return the original if not found
  });
}

/**
 * Resolves embedded expressions within a string using {{expression}} syntax.
 * This handles full expression evaluation between {{ and }} delimiters.
 * @param {string} str - The string containing embedded expressions.
 * @param {object} context - Context object containing values for evaluation.
 * @returns {string} - The string with embedded expressions replaced with their evaluated values.
 */
async function resolveEmbeddedExpressions(str: any, context: any, isCondition: boolean = false): Promise<any> {
  /* c8 ignore next 3 - defensive: the only caller (resolveExpressionOrThrow) already guards typeof !== "string" before reaching here */
  if (typeof str !== "string") {
    return str;
  }
  const expressionRegex = /\{\{([^{}]+)\}\}/g;

  const parts: string[] = [];
  let lastIdx = 0;
  for (const m of str.matchAll(expressionRegex)) {
    parts.push(str.slice(lastIdx, m.index));
    try {
      // Resolve any meta values within the expression. Use the THROWING worker
      // (not the swallowing public resolveExpression) so a genuine failure lands
      // in the catch below and preserves the author's original {{...}}, rather
      // than leaking the half-resolved internal sub-expression (#423/#424).
      const resolvedExpression = await resolveExpressionOrThrow({
        expression: m[1].trim(),
        context: context,
      });

      // Convert the result to string for embedding
      if (resolvedExpression === undefined || resolvedExpression === null) {
        parts.push("");
        /* c8 ignore next 2 - defensive: resolveExpressionOrThrow already JSON.stringifies any object result, so an object never reaches here */
      } else if (typeof resolvedExpression === "object") {
        parts.push(JSON.stringify(resolvedExpression));
      } else {
        parts.push(String(resolvedExpression));
      }
    } catch (error: any) {
      // Kept as text, a condition would read as true. A host that compiles
      // expressions keeps the text, as it always has (ADR 01303).
      if (isCondition && !getHost().compileExpression) throw error;
      log(
        `Couldn't evaluate embedded expression \`${m[1]}\`; preserving it verbatim: ${error.message}`,
        "warning"
      );
      parts.push(m[0]); // Preserve the original {{...}} when evaluation fails.
    }
    lastIdx = m.index! + m[0].length;
  }
  parts.push(str.slice(lastIdx));
  return parts.join("");
}

/**
 * Gets a nested property from an object by its path.
 * @param {object} obj - The object to get the property from.
 * @param {string} path - The path to the property (e.g., 'a.b.c' or 'a.b[0].c').
 * @returns {*} - The value of the property, or undefined if not found.
 */
function getNestedProperty(obj: any, path: string): any {
  if (!obj || !path) return undefined;

  const parts = path.split(".");
  let current = obj;

  for (const part of parts) {
    if (current === null || current === undefined) return undefined;

    // Check if this part uses array notation like "data[0]"
    const arrayMatch = part.match(/^([\w$]+)(?:\[(\d+)\])$/);
    if (arrayMatch) {
      const [, propName, indexStr] = arrayMatch;
      const index = parseInt(indexStr!, 10);

      // First access the array property
      current = current[propName!];
      if (current === null || current === undefined) return undefined;

      // Then access the array index
      current = current[index];
    } else {
      current = current[part];
    }
  }

  return current;
}

/**
 * Checks if an expression contains operators.
 * @param {string} expression - The expression to check.
 * @returns {boolean} - Whether the expression contains operators.
 */
function containsOperators(expression: string, allowOperators: boolean = false): boolean {
  // Function-call operators are ALWAYS active (today's behavior). These are used
  // by the default resolveExpression path (variables, interpolation) and must
  // remain unchanged regardless of allowOperators.
  const functionOperatorRegex = /jq\(|extract\(|totp\(/;
  if (functionOperatorRegex.test(expression)) {
    return true;
  }

  // Comparison and word operators are OPT-IN. They are only active on the
  // condition path (evaluateAssertion), so operator-like text inside an
  // ordinary variable value (e.g. "a > b", "x contains y", a file path
  // containing "contains") is never evaluated.
  if (!allowOperators) {
    return false;
  }

  // Comparison operators. Bounded so the multi-char operators (==, !=, >=, <=)
  // are matched as units and the bare < / > don't get confused with => / <=.
  // We require a non-operator char (or start) before, and a non-operator char
  // (or end) after, so that ">=" is not also seen as ">" + "=".
  const comparisonRegex = /(==|!=|>=|<=|>|<)/;
  if (comparisonRegex.test(expression)) {
    return true;
  }

  // Word operators. Whitespace/anchor-bounded so identifiers like "containsFoo",
  // "matchesRegex", or file paths are not matched — only the standalone words
  // surrounded by whitespace (or string boundaries) count.
  const wordOperatorRegex = /(^|\s)(contains|oneOf|matches)(\s|$)/;
  if (wordOperatorRegex.test(expression)) {
    return true;
  }

  return false;
}

// Compiled-evaluator caches for evaluateExpression, one per host's compiler: the
// CLI's `new Function`, or the interpreter (ADR 01303). Compiling is a full
// parse, and in the CLI a JIT compile too; the same (argNames, preprocessed-source) pair
// always yields an identical function body, so caching it removes the
// per-evaluation compile cost for conditional/routed steps that re-evaluate
// the same expressions. See the keying rationale at the construction site.
// Logs a failed evaluation. `full` quotes substituted values, which can hold data
// a page's reader shouldn't find in the console. So only a host that compiles
// expressions, the CLI, shows it. Another gets the kind of problem, from the error.
function logFailure(full: string, what: string, error: any): void {
  log(getHost().compileExpression ? full : `Couldn't ${what}: ${failureKind(error)}`, "error");
}
// Why an evaluation failed, without quoting a value.
function failureKind(error: any): string {
  if (error instanceof UnsupportedExpression) return error.message;
  return error instanceof SyntaxError
    ? "a pattern in it isn't a valid regular expression."
    : error instanceof TypeError
      ? "a value in it is missing, or isn't the type it needs."
      : "it failed while running.";
}

type Compile = (names: string[], source: string) => (...values: any[]) => any;
const compiledEvaluators = new WeakMap<Compile, Map<string, ReturnType<Compile>>>();

/**
 * Evaluates an expression containing operators.
 * @param {string} expression - The expression to evaluate.
 * @param {object} context - Context object that might be needed for evaluation.
 * @param {object} options - `compile`: what runs the expression, the host's
 *   compiler by default. `strict`: throw every failure, rather than log it and
 *   return undefined.
 * @returns {*} - The result of the evaluation.
 */
async function evaluateExpression(
  expression: string,
  context: any,
  { compile = getHost().compileExpression ?? interpretExpression, strict = false }: { compile?: Compile; strict?: boolean } = {}
): Promise<any> {
  const loadedJq: any = /\bjq\(/.test(expression) ? await jq : undefined;
  // Like jq above: wait here so totp() below stays synchronous.
  if (/\btotp\(/.test(expression)) await waitForFreshTotpWindow();
  try {
    // Handle special operators that aren't valid JS syntax
    expression = preprocessExpression(expression);

    // Create a safe evaluation context
    const evalContext: Record<string, any> = {
      ...context,
      contains: (a: any, b: any) => {
        if (typeof a === "string") return a.includes(b);
        if (Array.isArray(a)) return a.includes(b);
        if (typeof a === "object" && a !== null) return b in a;
        return false;
      },
      oneOf: (value: any, options: any) => {
        if (!Array.isArray(options)) return false;
        return options.includes(value);
      },
      matches: (str: any, regex: any) => {
        if (typeof str !== "string") return false;
        return new RegExp(regex).test(str);
      },
      //   jsonpath: (obj, path) => {
      //     try {
      //       return JSONPath({ path, json: obj });
      //     } catch (e) {
      //       log(`JSONPath error: ${e.message}`, "error");
      //       return null;
      //     }
      //   },
      //   xpath: (xml, path) => {
      //     try {
      //       const doc = new DOMParser().parseFromString(xml);
      //       return xpath.select(path, doc);
      //     } catch (e) {
      //       log(`XPath error: ${e.message}`, "error");
      //       return null;
      //     }
      //   },
      extract: (str: string, regex: string) => {
        try {
          const re = new RegExp(regex);
          const match = str.match(re);
          if (match && match.length > 1) {
            return match[1]; // First capture group
          } else {
            return match ? match[0] : null; // Full match or null if no match
          }
        } catch (e: any) {
          logFailure(`Regex extraction error: ${e.message}`, "run `extract()`", e);
          return null;
        }
      },
      // jq-web loads asynchronously, so it's awaited above, and this runs
      // synchronously: `jq(...) == 1` then compares the value, not a Promise. A
      // bad query throws. It's marked so the catch below rethrows it, which lets
      // the embedded loop preserve the original {{...}} and a condition be false.
      jq: (json: any, query: string) => {
        // jq-web is an emscripten/WASM build of jq. On a jq COMPILE error (e.g.
        // an invalid query) its runtime leaks jq's own exit code (3) into
        // process.exitCode as a side effect. A handled bad query must never
        // redden the caller's exit code, so snapshot and restore it.
        const proc = (globalThis as any).process;
        const prevExitCode = proc?.exitCode;
        try {
          return loadedJq.json(json, query);
        } catch (error: any) {
          throw Object.assign(error, { rethrow: true, jq: true });
        } finally {
          if (proc && proc.exitCode !== prevExitCode) {
            proc.exitCode = prevExitCode;
          }
        }
      },
      // A bad secret throws; rethrown below like jq's so {{...}} stays verbatim.
      totp: (secret: string) => {
        try {
          return totp(secret);
        } catch (error: any) {
          throw Object.assign(error, { rethrow: true });
        }
      },
    };

    // The expression's string
    // literals are already escaped at construction — masked user literals are
    // restored verbatim as valid JS source, and the `matches /regex/` pattern
    // escapes its own backslashes/quotes. A previous blunt global
    // `\\` -> `\\\\` doubling here corrupted intentional escapes (e.g. \" inside
    // a literal, or a regex containing a double-quote), so it has been removed.
    //
    // Memoize the compiled evaluator: `new Function(...)` re-parses + re-JITs
    // the body on every call, but the compiled function depends ONLY on the
    // preprocessed expression source and the argument-name list (the helper
    // names plus this call's context keys, in order). The context VALUES are
    // passed in per call, so a cached function is reused safely across calls
    // with the same key. Keyed by comma-joined argNames + space + source (arg
    // names are identifiers with no spaces, so the first space is an
    // unambiguous delimiter). Encoding arg ORDER means a different
    // key order (which changes the positional arg binding) never reuses a
    // function compiled for a different order.
    const argNames = Object.keys(evalContext);
    const cacheKey = `${argNames.join(",")} ${expression}`;
    let cache = compiledEvaluators.get(compile);
    if (!cache) compiledEvaluators.set(compile, (cache = new Map()));
    let evaluator = cache.get(cacheKey);
    if (!evaluator) {
      evaluator = compile(argNames, expression);
      cache.set(cacheKey, evaluator);
    }
    return evaluator(...Object.values(evalContext));
  } catch (error: any) {
    if (strict || error?.rethrow) throw error;
    logFailure(`Error evaluating expression '${expression}': ${error.message}`, "evaluate an expression", error);
    return undefined;
  }
}

// --- Values bound by name (ADR 01328) ---------------------------------------
// `bindExpression` swaps each reference for a name and keeps its value beside
// the source, so a value is never read as code. `{{...}}` in step fields, in
// `variables`, and in conditions all run this way.

const EMBEDDED = /\{\{([^{}]+)\}\}/g;
const STRING_LITERAL = `"[^"\\\\]*(?:\\\\.[^"\\\\]*)*"|'[^'\\\\]*(?:\\\\.[^'\\\\]*)*'`;
// A `matches /pattern/`, where a reference is text to match, not a name.
const PATTERN = `(?<=\\smatches\\s{1,20})/(?:[^/\\\\\\n]|\\\\.)+/`;
// Groups: a `$$` path, and a `$NAME`, with replaceEnvs' rule for its end.
const REFERENCE = `${META_TOKEN_SOURCE}|(?<!\\$)\\$([a-zA-Z0-9_]+)(?![a-zA-Z0-9_$])`;
// In a pattern, a `$` after a `$NAME` is the end of the text.
const PATTERN_REFERENCE = `${META_TOKEN_SOURCE}|(?<!\\$)\\$([a-zA-Z0-9_]+)(?![a-zA-Z0-9_]|\\$(?![/|)]))`;
const FUNCTION_CALL = /\b(?:jq|extract|totp)\(/;

interface BoundExpression {
  source: string;
  /** Each bound name's value, as an operand, and under the name and AUTHORED, its text. */
  values: Record<string, any>;
  /** The value, as it is, when the expression is one reference and nothing else. */
  lone?: { value: any };
  /** References with no value, as written. */
  missing: string[];
  /** The `$NAME`s it reads. */
  variables: string[];
}

/** A value as text, inside other text: an object as JSON, and nothing for null. */
function asText(value: any): string {
  if (value === null || value === undefined) return "";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

// Text that reads as a number, a boolean, or null is one in a computation, as
// in a condition. Not with a leading zero, or more digits than a number keeps.
function asOperand(value: any): any {
  if (typeof value !== "string") return value;
  if (value === "true" || value === "false") return value === "true";
  if (value === "null") return null;
  if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)) return value;
  const number = Number(value);
  return Number.isSafeInteger(Math.trunc(number)) ? number : value;
}

const inLiteral = (value: any, quote: string): string =>
  JSON.stringify(asText(value))
    .slice(1, -1)
    .replace(/\\"/g, quote === '"' ? '\\"' : '"')
    .replace(/'/g, quote === "'" ? "\\'" : "'")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");

// A value as text to match, inside a `/pattern/`.
const inPattern = (value: any): string =>
  asText(value)
    .replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&")
    .replace(/["'\s]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);

// A `$NAME`'s value, which replaceEnvs also registers for masking. Undefined when
// it's unset, or refers back to itself.
function variableValue(name: string): any {
  const env = getHost().env;
  if (!Object.hasOwn(env, name)) return undefined;
  if (env[name] === "") return "";
  try {
    return replaceEnvs(`$${name}`);
  } catch {
    return undefined;
  }
}

function referenceValue(path: string | undefined, name: string | undefined, context: any): any {
  const value = path !== undefined ? getMetaValue(path, context) : variableValue(name!);
  // An inherited method, such as `$$steps.a.outputs.constructor`, isn't data.
  return typeof value === "function" ? undefined : value;
}

// A `$NAME` inside a `$$` path, such as `$$response.body.$FIELD`, names part of
// it. Only plain names go in, so a value can't add code.
function fillPaths(expression: string): string {
  return expression.replace(/\$\$[\w.[\]~#/$-]+/g, (path) =>
    path.replace(/(?<=[^$])\$([a-zA-Z0-9_]+)/g, (match, name) => {
      const value = variableValue(name);
      return typeof value === "string" && /^[\w.~-]+$/.test(value) ? value : match;
    })
  );
}

/** Bind every `$$` reference and `$NAME` in an authored expression. `count` is the first free name. */
function bindExpression(authored: string, context: any, count: number = 0): BoundExpression {
  const expression = fillPaths(authored);
  const bound: BoundExpression = { source: "", values: {}, missing: [], variables: [] };
  const read = (match: string, path?: string, name?: string): any => {
    const value = referenceValue(path, name, context);
    if (value === undefined) return undefined;
    if (name !== undefined) bound.variables.push(name);
    return value;
  };
  bound.source = expression.replace(new RegExp(`(${STRING_LITERAL}|${PATTERN})|${REFERENCE}`, "g"), (match, literal, path, name, offset: number) => {
    if (literal !== undefined) {
      // One with no value stays as text, as it does in a condition.
      return literal.replace(new RegExp(literal[0] === "/" ? PATTERN_REFERENCE : REFERENCE, "g"), (inner: string, innerPath?: string, innerName?: string) => {
        const value = read(inner, innerPath, innerName);
        if (value === undefined) return inner;
        return literal[0] === "/" ? inPattern(value) : inLiteral(value, literal[0]);
      });
    }
    const value = read(match, path, name);
    if (value === undefined) {
      bound.missing.push(match);
      return match;
    }
    if (match === expression) bound.lone = { value };
    // `extract` and `totp` take text, so `007` and `1.50` stay as they are.
    const takesText =
      /\b(?:extract|totp)\(\s*$/.test(expression.slice(Math.max(0, offset - 100), offset)) || /^\s+extract\s/.test(expression.slice(offset + match.length));
    const id = `__DDREF${count++}__`;
    bound.values[id] = takesText && typeof value !== "object" ? String(value) : asOperand(value);
    if (value !== null) bound.values[id + AUTHORED] = asText(value);
    return id;
  });
  return bound;
}

class NoValue extends Error {}

// The result of a bound expression. Throws when a reference has no value, or the
// result isn't one.
async function evaluateBound(bound: BoundExpression, context: any, compile?: Compile): Promise<any> {
  if (bound.missing.length) {
    const [first] = bound.missing;
    throw new NoValue(
      `\`${first}\` ${first.startsWith("$$") ? "has no value." : "isn't set."}`
    );
  }
  if (bound.lone) return bound.lone.value;
  const result = await evaluateExpression(bound.source, { ...context, ...bound.values }, { compile, strict: true });
  if (typeof result === "number" && !Number.isFinite(result)) throw new NoValue("the result isn't a number.");
  if (result === undefined) throw new NoValue("the result is empty.");
  return result;
}

const OPERANDS: Operands = {
  number(value) {
    const operand = asOperand(value);
    return typeof operand === "number" ? operand : undefined;
  },
  text: asText,
};
// Inside `{{...}}`, a math symbol computes only between numbers (ADR 01328). In a
// field, the interpreter runs in every host, so it takes the documented syntax alone.
const compileField: Compile = (names, source) => interpretExpression(names, source, OPERANDS);
// In `variables` and conditions, a host that compiles expressions, the CLI, also
// runs what the interpreter doesn't have, as it always did.
const compileEmbedded: Compile = (names, source) => {
  let run: ReturnType<Compile> | undefined;
  return (...values) => {
    try {
      return (run ??= compileField(names, source))(...values);
    } catch (error: any) {
      const compile = getHost().compileExpression;
      if (!compile || !(error instanceof UnsupportedExpression)) throw error;
      try {
        return compile(names, source)(...values);
      } catch (failure: any) {
        throw failure instanceof SyntaxError || failure instanceof ReferenceError ? error : failure;
      }
    }
  };
};

// A body such as `$$title - My Site`, which isn't valid syntax, but whose only
// operators are math symbols. One side isn't a number, so it's text with the
// values filled in. Undefined for anything else.
function mathText(body: string, bound: BoundExpression): string | undefined {
  if (bound.missing.length || FUNCTION_CALL.test(body)) return undefined;
  const shape = bound.source.replace(new RegExp(`${STRING_LITERAL}|${PATTERN}`, "g"), "_");
  const question = shape.indexOf("?");
  if (/[=!]=|[<>]|&&|\|\||^!|\s(?:contains|oneOf|matches)\s/.test(shape) || (question !== -1 && shape.includes(":", question))) return undefined;
  if (/[-+*/%]$/.test(shape) || !/[^\s([]\s*[-+*/%]\s*[^\s)\]]/.test(shape)) return undefined;
  // With only `$NAME`s, it could be another tool's template. So one has to be beside the symbol.
  if (!/\$\$\w/.test(body) && (shape.includes("|") || !/__DDREF\d+__\s*[-+*/%]\s*\S|\S\s*[-+*/%]\s*__DDREF\d+__/.test(shape))) return undefined;
  return bound.source.replace(/__DDREF\d+__/g, (id) => bound.values[id + AUTHORED] ?? "null");
}

/** The result of a `{{...}}` body: a value, or text when a math symbol in it isn't between numbers. */
async function evaluateEmbedded(body: string, bound: BoundExpression, context: any, compile: Compile = compileEmbedded): Promise<any> {
  try {
    return await evaluateBound(bound, context, compile);
  } catch (error: any) {
    const text = error instanceof UnsupportedExpression ? mathText(body, bound) : undefined;
    if (text === undefined) throw error;
    return text;
  }
}

// Whether a `{{...}}` body that can't be resolved is an expression, which warns,
// or another tool's template. A `$$` reference or a function is Doc Detective's
// own. One with only `$NAME`s has to be valid, and to compute or compare.
function isExpression(body: string, bound: BoundExpression): boolean {
  if (/\$\$\w/.test(body) || FUNCTION_CALL.test(body)) return true;
  if (!bound.variables.length && !bound.missing.length) return false;
  const shape = bound.source.replace(new RegExp(REFERENCE, "g"), "__DDREF__").trim();
  // A path from an unset name or a call to it, as in Vue's `$route.params.id` and `$t('hello')`.
  if (/^__DDREF__(?:\.\w+|\[[^\]]*\])*$/.test(shape) || /__DDREF__\s*\(/.test(shape)) return false;
  try {
    interpretExpression([], preprocessExpression(shape));
    return true;
  } catch {
    return false;
  }
}

function warnUnresolved(text: string, error: any, fallback: string = "it stays as written"): void {
  const reason = error instanceof NoValue
    ? error.message
    : // jq's own message quotes the data, except about the query itself.
      error?.jq
      ? `\`jq()\` failed${/compile error/.test(error.message) ? `: ${error.message}` : "."}`
      : // The rest, such as `totp()`'s, are Doc Detective's own.
        error?.rethrow
        ? error.message
        : failureKind(error);
  log(`Couldn't resolve \`${text}\`, so ${fallback}: ${reason}`, "warning");
}

/**
 * The value of one `{{...}}` body in a step field. Returns undefined when it's
 * plain text, such as a Go or Jinja template. An expression that can't be
 * resolved warns, and gives `text`, the `{{...}}` as written. So does null, such
 * as `extract()` finding nothing, unless `allowNull`: as empty text it would make a
 * URL or an expected output that anything passes.
 */
async function resolveFieldExpression(text: string, body: string, context: any, allowNull: boolean = false): Promise<{ value: any } | undefined> {
  const bound = bindExpression(body, context);
  const intended = /\$\$\w/.test(body) || FUNCTION_CALL.test(body);
  if (!intended && !bound.variables.length && !bound.missing.length) return undefined;
  try {
    const value = await evaluateEmbedded(body, bound, context, compileField);
    if (value === null && !allowNull) throw new NoValue("the result is empty (`null`).");
    // A function can make a new secret from one, such as a `totp()` code.
    if (FUNCTION_CALL.test(body)) for (const name of bound.variables) registerEnvValue(name, asText(value));
    return { value };
  } catch (error: any) {
    if (!isExpression(body, bound) || (!intended && error instanceof UnsupportedExpression)) return undefined;
    if (bound.missing[0]?.startsWith("$$") && !/^\$\$(?:steps|platform)\b/.test(bound.missing[0])) {
      error.message += " Before a step runs, its fields can read only `$$steps.<stepId>.outputs` and `$$platform`.";
    }
    warnUnresolved(text, error);
    return { value: text };
  }
}

// An operator between two operands, with a space on each side, or a call. Without
// one, `{{...}}` in `variables` is text with references in it.
const COMPUTES =
  /\b(?:jq|extract|totp)\(|\S\s+(?:[=!]==?|[<>]=?|&&|\|\||[-+*/%?]|contains|oneOf|matches|extract)\s+\S|^!/;

// A variable holds text, so null is `null` there, which a condition reads back.
const asVariable = (value: any): string => (value === null ? "null" : asText(value));

/**
 * A `variables` value with no `{{...}}` that calls a function, such as
 * `extract($$stdio.stdout, "v(.+)")`. The whole value is the expression.
 */
async function resolveVariableCall(expression: string, context: any): Promise<any> {
  const bound = bindExpression(expression, context);
  const result = await evaluateExpression(bound.source, { ...context, ...bound.values });
  return typeof result === "object" ? JSON.stringify(result) : result;
}

/**
 * The text of one `{{...}}` body in a step's `variables`. One that isn't an
 * expression, or can't be resolved, is its text with the references filled in,
 * and one with no value keeps its name, as `variables` always did.
 */
async function resolveVariableExpression(text: string, body: string, context: any): Promise<string> {
  const bound = bindExpression(body, context);
  const asWritten = () =>
    fillPaths(body).replace(new RegExp(REFERENCE, "g"), (match, path?: string, name?: string) => {
      const value = referenceValue(path, name, context);
      return value === undefined ? match : asVariable(value);
    });
  if (!COMPUTES.test(bound.source.replace(new RegExp(STRING_LITERAL, "g"), "_"))) return asWritten();
  try {
    if (FUNCTION_CALL.test(body)) return asVariable(await evaluateExpression(bound.source, { ...context, ...bound.values }, { compile: compileEmbedded, strict: true }));
    return asVariable(await evaluateEmbedded(body, bound, context));
  } catch (error: any) {
    if (!isExpression(body, bound)) return asWritten();
    if (!FUNCTION_CALL.test(body)) {
      warnUnresolved(text, error, "it's text");
      return asWritten();
    }
    // A bad `jq()` query or `totp()` secret keeps the braces too, and a function
    // given nothing gives nothing (ADR 01014).
    if (error?.rethrow) {
      warnUnresolved(text, error);
      return text;
    }
    log(`Couldn't evaluate \`${text}\`, so it's empty: ${bound.missing.length ? `\`${bound.missing[0]}\` has no value.` : failureKind(error)}`, "error");
    return "";
  }
}

/** A step's `variables` value that the author wrote with `{{...}}`. */
async function resolveVariableTemplate(template: string, context: any): Promise<string> {
  let out = "";
  let last = 0;
  for (const match of template.matchAll(EMBEDDED)) {
    out += asText(replaceEnvs(template.slice(last, match.index)));
    out += await resolveVariableExpression(match[0], match[1].trim(), context);
    last = match.index + match[0].length;
  }
  return out + asText(replaceEnvs(template.slice(last)));
}

// The value of a condition with `{{...}}` in it. Each is evaluated and bound by
// name, and then the condition around them is. Before, the condition became
// text, and text that isn't empty is true (ADR 01328).
async function evaluateWrappedCondition(condition: string, context: any): Promise<any> {
  const whole = /^\s*\{\{([^{}]+)\}\}\s*$/.exec(condition);
  // One reference reads as it does with no braces.
  if (whole && bindExpression(whole[1].trim(), context).lone) {
    return resolveExpressionOrThrow({ expression: whole[1].trim(), context, allowOperators: true });
  }
  const evaluate = (body: string) =>
    // A bare word is text, as it is beside an operator.
    /^[A-Za-z][\w.-]*$/.test(body) && !["true", "false", "null"].includes(body) ? body : evaluateEmbedded(body, bindExpression(body, context), context);
  const values: Record<string, any> = {};
  const hold = (value: any): string => {
    const id = `__DDREF${Object.keys(values).length}__`;
    values[id] = value;
    return id;
  };
  let expression = "";
  let last = 0;
  for (const match of condition.matchAll(new RegExp(`(${STRING_LITERAL}|${PATTERN})|${EMBEDDED.source}`, "g"))) {
    const [text, literal, body] = match;
    expression += condition.slice(last, match.index);
    last = match.index + text.length;
    if (body !== undefined) expression += hold(asOperand(await evaluate(body.trim())));
    else if (!text.includes("{{")) expression += text;
    else if (text[0] === "/") expression += text.replace(/\{\{/g, "\\{\\{");
    else {
      // A string: join its text and its results, as one value. In a string, as in
      // a field, `{{...}}` that refers to nothing is text.
      let joined = "";
      let from = 1;
      const plain = (end: number) => interpretExpression([], `${literal[0]}${literal.slice(from, end)}${literal[0]}`)();
      for (const inner of literal.matchAll(EMBEDDED)) {
        const bound = bindExpression(inner[1].trim(), context);
        if (!/\$\$\w/.test(inner[1]) && !bound.variables.length && !FUNCTION_CALL.test(inner[1])) continue;
        joined += plain(inner.index) + asText(await evaluateEmbedded(inner[1].trim(), bound, context));
        from = inner.index + inner[0].length;
      }
      expression += hold(joined + plain(literal.length - 1));
    }
  }
  const bound = bindExpression(expression + condition.slice(last), context, Object.keys(values).length);
  return evaluateBound({ ...bound, values: { ...values, ...bound.values } }, context);
}

/**
 * Preprocesses an expression to handle special operators like 'contains', 'oneOf', and 'matches'.
 * Also handles unquoted string literals that should be treated as strings not variables.
 * @param {string} expression - The expression to preprocess.
 * @returns {string} - The preprocessed expression.
 */
function preprocessExpression(expression: string): string {
  // Quote-awareness (Defect A): the infix/comparison rewrites below scan RAW
  // text, so a quoted string literal containing spaces or operator
  // characters/words (e.g. "a > b", "x contains y") would get mangled. To
  // prevent that, MASK every quoted string literal ('...' or "...") with a
  // space/operator-free placeholder token BEFORE running the rewrites, then
  // RESTORE the literals at the very end (before the string is handed to
  // `new Function`). Masking runs first so operator detection/quoting never
  // scans inside string contents. The `matches /regex/` slash form is NOT a
  // quoted literal, so it is left untouched here and handled normally below.
  const maskedLiterals: string[] = [];
  expression = expression.replace(
    /"[^"\\]*(?:\\.[^"\\]*)*"|'[^'\\]*(?:\\.[^'\\]*)*'/g,
    (literal: string) => {
      const token = `__DDSTR${maskedLiterals.length}__`;
      maskedLiterals.push(literal);
      return token;
    }
  );

  // Restore a possibly-masked token back to its original literal. Placeholder
  // tokens are emitted verbatim by the rewrites (they look like a bare
  // identifier), so quoteIfLiteral must treat them as already-quoted. So does
  // a `bindExpression` name, which stands for a value.
  const isMaskToken = (token: string): boolean => /^__DD(?:STR|REF)\d+__$/.test(token);

  // Helper: quote a token as a JS string literal unless it is already a
  // quoted string, a number (incl. decimals), a boolean/null literal, an
  // array/object literal, a parenthesized/function expression, or a masked
  // string-literal placeholder (which restores to its own quoted literal).
  const quoteIfLiteral = (token: string): string => {
    if (isMaskToken(token)) return token; // masked literal, restored later
    if (/^['"`]/.test(token)) return token; // already quoted
    if (/^-?\d+(\.\d+)?$/.test(token)) return token; // numeric
    if (/^[\[\{\(]/.test(token)) return token; // array/object/expr literal
    if (["true", "false", "null", "undefined", "NaN", "Infinity"].includes(token))
      return token;
    return `"${token}"`;
  };

  // Helper: quote bare words inside a `oneOf` options array literal, e.g.
  // `[linux, mac, windows]` -> `["linux", "mac", "windows"]`. Unlike
  // `contains`'s single RHS operand, `oneOf`'s RHS is a whole array literal,
  // so quoteIfLiteral alone (applied to the full "[...]" string) never fires:
  // the string starts with "[" and is returned unchanged, leaving bare words
  // inside as unquoted JS identifiers that throw a ReferenceError in the
  // generated function — caught by evaluateExpression's try/catch and
  // surfaced as `undefined`, i.e. the condition fails closed with no
  // diagnostic (issue #585). Only rewrite an actual "[...]" literal; a bare
  // variable reference (e.g. an unresolved "$$opts") is left untouched so it
  // fails the same way it always has.
  const quoteArrayItems = (arrayLiteral: string): string => {
    const match = arrayLiteral.match(/^\[([\s\S]*)\]$/);
    if (!match) return arrayLiteral;
    const inner = match[1]!;
    if (inner.trim() === "") return arrayLiteral;
    // Split on top-level commas only, tracking bracket/brace/paren depth so a
    // nested literal item (e.g. a nested array) isn't split mid-way.
    const items: string[] = [];
    let depth = 0;
    let current = "";
    for (const char of inner) {
      if (char === "[" || char === "{" || char === "(") depth++;
      if (char === "]" || char === "}" || char === ")") depth--;
      if (char === "," && depth === 0) {
        items.push(current);
        current = "";
      } else {
        current += char;
      }
    }
    items.push(current);
    // Drop empty segments (a trailing comma, e.g. "[0, 1,]", or a hole, e.g.
    // "[a,,b]") instead of quoting them into a spurious "" element — real JS
    // array-literal syntax elides a trailing comma entirely, and quoting a
    // hole into "" would let an accidental extra comma silently make "" a
    // valid oneOf match.
    return `[${items
      .map((item) => item.trim())
      .filter((item) => item !== "")
      .map((item) => quoteIfLiteral(item))
      .join(", ")}]`;
  };

  // ReDoS hardening (CodeQL js/polynomial-redos). The infix-operator rewrites
  // below scan the WHOLE expression with a global `replace`. Their left operand
  // pattern (`LEFT`) and the bare RHS used an UNBOUNDED `\S+` (and the unrolled
  // quoted forms). On an adversarial operand — a long run of non-space chars
  // that ALMOST matches but lacks the trailing operator — the engine retries the
  // long scan at every start position, which is polynomial (O(n^2)) in the
  // operand length. Two structural mitigations, neither of which changes the
  // result for any realistic condition:
  //   1. Keyword guard: skip a rewrite entirely unless its operator word is
  //      actually present (whitespace/anchor-bounded). The common attack — long
  //      junk with no operator at all — then never runs the expensive regex.
  //   2. Bounded quantifiers: cap every unbounded run with an explicit upper
  //      bound (`OPERAND_MAX`). A bounded quantifier cannot backtrack
  //      super-linearly, so even a keyword-bearing adversarial input is linear.
  // Operands longer than the bound are simply left un-rewritten (treated as
  // ordinary identifiers); real condition operands are far shorter.
  const OPERAND_MAX = 1024;
  const hasWordOperator = (op: string): boolean =>
    new RegExp(`(^|\\s)${op}(\\s|$)`).test(expression);
  // A left operand for an infix word operator: a quoted string literal (which
  // may itself contain spaces) or a run of non-space characters — all bounded.
  // Note: string literals are masked to `__DDSTRn__` BEFORE this point, so the
  // quoted alternatives are effectively defensive; the bare run is what matches.
  const LEFT =
    `("[^"\\\\]{0,${OPERAND_MAX}}(?:\\\\.[^"\\\\]{0,${OPERAND_MAX}}){0,${OPERAND_MAX}}"` +
    `|'[^'\\\\]{0,${OPERAND_MAX}}(?:\\\\.[^'\\\\]{0,${OPERAND_MAX}}){0,${OPERAND_MAX}}'` +
    `|\\S{1,${OPERAND_MAX}})`;
  const RIGHT_BARE = `(\\S{1,${OPERAND_MAX}})`;

  // Replace "contains" operator (infix): <left> contains <right>
  if (hasWordOperator("contains")) {
    expression = expression.replace(
      new RegExp(`${LEFT}\\s+contains\\s+${RIGHT_BARE}`, "g"),
      (_m: string, left: string, right: string) =>
        `contains(${quoteIfLiteral(left)}, ${quoteIfLiteral(right)})`
    );
  }

  // Replace "oneOf" operator (infix): <value> oneOf <options>
  if (hasWordOperator("oneOf")) {
    expression = expression.replace(
      new RegExp(`${LEFT}\\s+oneOf\\s+(.+)$`),
      (_m: string, left: string, right: string) =>
        `oneOf(${quoteIfLiteral(left)}, ${quoteArrayItems(right.trim())})`
    );
  }

  // Replace "matches" operator (infix): <str> matches <regex>.
  // The regex may be written as a /pattern/ literal (which may contain spaces)
  // or a bare/quoted string (no spaces). The RHS alternation tries the
  // slash-literal form first so a pattern like /hello world/ is captured whole.
  if (hasWordOperator("matches")) {
    expression = expression.replace(
      new RegExp(
        `${LEFT}\\s+matches\\s+(\\/[^\\/\\\\]{0,${OPERAND_MAX}}(?:\\\\.[^\\/\\\\]{0,${OPERAND_MAX}}){0,${OPERAND_MAX}}\\/[a-z]*|\\S{1,${OPERAND_MAX}})`,
        "g"
      ),
      (_m: string, left: string, right: string) => {
        // Strip /.../ regex-literal delimiters into a plain string pattern.
        const reLiteral = right.match(/^\/(.*)\/[a-z]*$/);
        // Build a JS string literal for the regex source. Escape backslashes
        // FIRST, then double-quotes, so a pattern like /\d/ or /a"b/ survives
        // intact into `new Function` (CodeQL: incomplete string escaping). For a
        // bare/quoted RHS, defer to quoteIfLiteral.
        const pattern = reLiteral
          ? `"${reLiteral[1]!.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`
          : quoteIfLiteral(right);
        return `matches(${quoteIfLiteral(left)}, ${pattern})`;
      }
    );
  }

  // Replace "extract" operator if used with infix notation. A masked literal
  // placeholder (__DDSTRn__) is already a quoted literal once restored, so it
  // must NOT be re-wrapped in quotes here. ReDoS-hardened (CodeQL
  // js/polynomial-redos): guarded on the keyword's presence and the unbounded
  // `\S+` operands bounded with `OPERAND_MAX`, so an adversarial non-`extract`
  // operand can't drive O(n^2) backtracking across the global scan.
  if (/(^|\s)extract(\s|$)/.test(expression))
  expression = expression.replace(
    new RegExp(`(\\S{1,${OPERAND_MAX}})\\s+extract\\s+(\\S{1,${OPERAND_MAX}})`, "g"),
    (match: string, left: string, right: string) => {
      // If left side is not quoted and isn't a defined variable, add quotes
      if (
        !isMaskToken(left) &&
        ((!/^['"`]/.test(left) && !/^[\d\{\}\[\]\(\)]/.test(left)) ||
          typeof left === "string")
      ) {
        left = `"${left}"`;
      }
      // If right side is not quoted and looks like a string literal, add quotes
      if (!isMaskToken(right) && !/^['"`]/.test(right)) {
        right = `"${right}"`;
      }
      return `extract(${left}, ${right})`;
    }
  );
  // Fix quoting around "extract" operator
  // If inputs are not quoted, add quotes. Operand runs are bounded
  // (CodeQL js/polynomial-redos) so a long comma-free argument can't backtrack.
  expression = expression.replace(
    new RegExp(`extract\\(([^,]{1,${OPERAND_MAX}}),\\s*([^,]{1,${OPERAND_MAX}})\\)`, "g"),
    (match: string, left: string, right: string) => {
      if (!isMaskToken(left.trim()) && !/^['"`]/.test(left)) {
        left = `"${left}"`;
      }
      if (!isMaskToken(right.trim()) && !/^['"`]/.test(right)) {
        right = `"${right}"`;
      }
      return `extract(${left}, ${right})`;
    }
  );

  // Handle unquoted identifiers on both sides of comparisons
  // First handle unquoted identifiers on the right side of comparisons
  expression = expression.replace(
    // `\w|` in the lookahead stops backtracking into a name: without it,
    // `== totp(` matched "tot" and became `== "tot"p(`.
    /(==|!=|>|>=|<|<=)\s+([A-Za-z]\w*)(?!\w|\s*[\(\.\[])/g,
    (match: string, operator: string, word: string) => {
      // Skip JavaScript keywords that might be valid in expressions
      const jsKeywords = [
        "true",
        "false",
        "null",
        "undefined",
        "NaN",
        "Infinity",
      ];
      if (!jsKeywords.includes(word)) {
        return `${operator} "${word}"`;
      }
      return match;
    }
  );

  // Now handle potential string literals without quotes on the LEFT side of a
  // comparison (like variable names not in context). Only match tokens that
  // START with a letter so pure-numeric operands — including decimals like
  // "0.6" where the dot is a word boundary — are never quoted and stay
  // numeric. Anchored to whitespace/start so we don't grab a digit run that
  // follows a decimal point.
  expression = expression.replace(
    /(^|\s)([A-Za-z]\w*)\s*(==|!=|>=|<=|>|<)/g,
    (match: string, pre: string, word: string, operator: string) => {
      // Skip meta values (already processed) and known variables in context
      if (
        word.startsWith("$$") ||
        ["true", "false", "null", "undefined", "NaN", "Infinity"].includes(word)
      ) {
        return match;
      }
      // Add quotes around identifiers that might be string literals
      return `${pre}"${word}" ${operator}`;
    }
  );

  // RESTORE masked string literals (Defect A). Done last, after every rewrite,
  // so the literal contents are reinserted verbatim into the JS skeleton and
  // never participated in operator detection/quoting. Out of scope: bare
  // bracket regex `matches [a-c]+` (use the slash form `/[a-c]+/`); `oneOf`
  // greedily consumes to end-of-string (must be the last operator).
  if (maskedLiterals.length > 0) {
    expression = expression.replace(
      /__DDSTR(\d+)__/g,
      (_m: string, idx: string) => maskedLiterals[Number(idx)]!
    );
  }

  return expression;
}

/**
 * Evaluates an assertion based on the given expression and context.
 * @param {string} assertion - The assertion expression.
 * @param {object} context - Context object containing meta values.
 * @returns {boolean} - Whether the assertion passes.
 */
async function evaluateAssertion(assertion: any, context: any): Promise<boolean> {
  try {
    // Fail-closed (Defect B): detect UNRESOLVED meta references at resolution
    // time, by re-running the same getMetaValue lookups against the raw
    // assertion. If any referenced $$token resolves to undefined, the condition
    // is false. We do NOT scan the RESOLVED string for /\$\$\w/ — that
    // false-positives when a resolved value legitimately contains literal
    // "$$word". The default resolveExpression path is unaffected: it still
    // passes unresolved tokens through as literals for interpolation/variables.
    if (
      typeof assertion === "string" &&
      hasUnresolvedMetaReference(assertion, context)
    ) {
      log(
        `Condition '${assertion}' has an unresolved meta value; treating as false.`,
        "warning"
      );
      return false;
    }

    const resolvedAssertion =
      typeof assertion === "string" && assertion.search(EMBEDDED) !== -1
        ? await evaluateWrappedCondition(assertion, context)
        : await resolveExpressionOrThrow({ expression: assertion, context, allowOperators: true });

    // If the resolved assertion is already a boolean, return it
    if (typeof resolvedAssertion === "boolean") {
      return resolvedAssertion;
    }

    // If it's a string that equals 'true' or 'false', convert to boolean
    if (resolvedAssertion === "true") return true;
    if (resolvedAssertion === "false") return false;

    // Nothing found.
    if (resolvedAssertion === null || resolvedAssertion === "null") return false;

    // Text with nothing to evaluate, like an unset `$VAR`, isn't a check.
    if (typeof assertion === "string" && !CONDITION_SYNTAX.test(assertion)) {
      log(`Condition '${assertion}' has nothing to evaluate; treating as false.`, "warning");
      return false;
    }

    // Otherwise evaluate it
    return !!resolvedAssertion;
  } catch (error: any) {
    if (error instanceof UnsupportedExpression) {
      // As the author wrote it: a guard binds `$NAME` as `$$env.NAME`.
      const authored = String(assertion).replace(/\$\$env\.(?=\w)/g, "$$");
      log(`Couldn't evaluate \`${authored}\`: ${error.message}`, "error");
      return false;
    }
    log(`Error evaluating assertion '${assertion}': ${error.message}`, "error");
    return false;
  }
}

export { resolveExpression, resolveExpressionOrThrow, resolveFieldExpression, resolveVariableCall, resolveVariableTemplate, asText, FUNCTION_CALL, EMBEDDED, evaluateAssertion, getMetaValue, replaceMetaValues };
