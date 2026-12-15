// Arazzo 1.0 → Doc Detective spec (ADR 01293). Pure and browser-safe: the CLI
// and the widget both translate with it, then run the spec as usual.
//
// workflows → tests, steps → httpRequest steps, sourceDescriptions → openApi[].
// Values move through Doc Detective variables: `$inputs.x` → `$x`, a step
// output → a `variables` export named `<workflow>_<step>_<output>`, read back as
// `$<workflow>_<step>_<output>`, and a workflow output → `<workflow>_<output>`.
// Anything that doesn't map throws one ArazzoTranslationError listing it all.

export interface ArazzoInput {
  name: string;
  description?: string;
  default?: any;
  required: boolean;
  workflowId: string;
}

export interface ArazzoOutput {
  workflowId: string;
  name: string;
  variable: string;
}

export interface ArazzoTranslation {
  spec: any;
  inputs: ArazzoInput[];
  outputs: ArazzoOutput[];
}

export class ArazzoTranslationError extends Error {
  unsupported: string[];
  constructor(unsupported: string[]) {
    super(`Couldn't translate the Arazzo document:\n- ${unsupported.join("\n- ")}`);
    this.name = "ArazzoTranslationError";
    this.unsupported = unsupported;
  }
}

// The problem a `workflowId` that names no workflow reports. Exported so a
// caller that checks first says exactly what translation would.
export const unknownWorkflow = (id: string) => `no workflow has the \`workflowId\` \`${id}\`.`;

export const isArazzo = (doc: any): boolean => !!doc && typeof doc === "object" && !Array.isArray(doc) && "arazzo" in doc;

/** The lists translation walks that aren't lists of objects, so a malformed document says what's wrong. */
export function malformedLists(doc: any): string[] {
  const bad = (list: any) =>
    list !== undefined && !(Array.isArray(list) && list.every((item) => item && typeof item === "object" && !Array.isArray(item)));
  const problems = ["sourceDescriptions", "workflows"].filter((key) => bad(doc[key])).map((key) => `\`${key}\` must be a list of objects.`);
  if (problems.length) return problems;
  return (doc.workflows ?? []).flatMap((wf: any) =>
    bad(wf.steps) ? [`workflow \`${wf.workflowId}\`'s \`steps\` must be a list of objects.`] : []
  );
}

/** A name usable as a Doc Detective variable: `^[A-Za-z0-9_]+$`. */
const varName = (...parts: string[]) => parts.join("_").replace(/[^A-Za-z0-9_]/g, "_");

const STATUS_CODES = Array.from({ length: 500 }, (_, i) => i + 100);
// A runtime expression token. A JSON pointer after `#` runs to whitespace,
// a quote, or a closing bracket.
const TOKEN = /\$(?:inputs|steps|workflows|outputs|response|request|statusCode|url|method|components|sourceDescriptions)\b[\w.\-]*(?:#\/[^\s'")\]}]*)?/g;
const OPS: Record<string, (a: number, b: number) => boolean> = {
  "==": (a, b) => a === b,
  "!=": (a, b) => a !== b,
  ">=": (a, b) => a >= b,
  "<=": (a, b) => a <= b,
  ">": (a, b) => a > b,
  "<": (a, b) => a < b,
};

/** Whether translating needs the OpenAPI descriptions loaded: operationPath steps, or path parameters. */
export function arazzoNeedsDescriptions(doc: any): boolean {
  return (doc?.workflows ?? []).some((wf: any) =>
    (wf?.steps ?? []).some(
      (step: any) =>
        step?.operationPath ||
        [...(wf.parameters ?? []), ...(step.parameters ?? [])].some((p: any) => resolveRef(doc, p)?.in === "path")
    )
  );
}

// `{ reference: "$components.parameters.x", value? }` and `{ $ref: "#/components/..." }`.
function resolveRef(doc: any, item: any): any {
  if (item && typeof item.reference === "string") {
    const target = getPath(doc, item.reference.replace(/^\$components\./, "components."));
    return target === undefined ? item : { ...target, ...(item.value !== undefined ? { value: item.value } : {}) };
  }
  if (item && typeof item.$ref === "string" && item.$ref.startsWith("#/")) {
    const target = pointer(doc, item.$ref.slice(1));
    return target === undefined ? item : target;
  }
  return item;
}

const getPath = (obj: any, dotted: string) => dotted.split(".").reduce((o, k) => o?.[k], obj);
const unescape = (key: string) => decodeURIComponent(key).replace(/~1/g, "/").replace(/~0/g, "~");
const pointer = (obj: any, ptr: string) => ptr.split("/").slice(1).map(unescape).reduce((o, k) => o?.[k], obj);

export function arazzoToSpec(
  doc: any,
  options: { workflowId?: string; descriptions?: Record<string, any> } = {}
): ArazzoTranslation {
  const problems: string[] = [];
  const workflows: any[] = doc?.workflows ?? [];
  const byId = new Map(workflows.map((wf) => [wf.workflowId, wf]));
  const sources: any[] = doc?.sourceDescriptions ?? [];

  // dependsOn order: depth-first, dependencies first, in document order.
  const ordered: any[] = [];
  const state = new Map<string, "visiting" | "done">();
  const visit = (id: string, from?: string) => {
    if (state.get(id) === "done") return;
    if (state.get(id) === "visiting") {
      // `from` is the workflow whose dependsOn closed the loop.
      return void problems.push(
        from === id
          ? `workflow \`${id}\` lists itself in \`dependsOn\`.`
          : `workflow \`${from}\` depends on \`${id}\`, which closes a \`dependsOn\` cycle.`
      );
    }
    const wf = byId.get(id);
    if (!wf) {
      return void problems.push(
        from ? `workflow \`${from}\` depends on \`${id}\`, which isn't a workflow in this document.` : unknownWorkflow(id)
      );
    }
    state.set(id, "visiting");
    for (const dep of wf.dependsOn ?? []) visit(dep, id);
    state.set(id, "done");
    ordered.push(wf);
  };
  if (options.workflowId) visit(options.workflowId);
  else for (const wf of workflows) visit(wf.workflowId);

  const inputs: ArazzoInput[] = [];
  const outputs: ArazzoOutput[] = [];
  // Each variable name, and the Arazzo name it came from: two names that
  // normalize to one variable would share its value.
  // The kind tags the owner, so an input and an output with one dotted name
  // still collide.
  const owners = new Map<string, { kind: string; name: string }>();
  const claim = (variable: string, name: string, kind: "input" | "step output" | "workflow output") => {
    const owner = owners.get(variable);
    if (owner === undefined) owners.set(variable, { kind, name });
    else if (owner.kind !== kind || owner.name !== name)
      problems.push(`\`${owner.name}\` and \`${name}\` both become the variable \`${variable}\`. Rename one.`);
    return variable;
  };
  const tests = ordered.map((wf) => {
    const wfId = String(wf.workflowId);
    const where = (stepId?: string) => (stepId ? `workflow \`${wfId}\` step \`${stepId}\`` : `workflow \`${wfId}\``);
    const outputExpr = new Map<string, string>(); // `<stepId>.<output>` → variable expression

    // One runtime expression. `mode`: a request value (`$VAR` only), a
    // `variables` expression (context: the step's outputs), or a condition
    // (context: { outputs, steps }).
    const token = (expr: string, mode: "value" | "variable" | "condition", at: string): string => {
      let m: RegExpMatchArray | null;
      if ((m = expr.match(/^\$inputs\.(.+)$/))) return `$${varName(m[1]!)}`;
      if ((m = expr.match(/^\$steps\.([^.]+)\.outputs\.(.+)$/))) return `$${varName(wfId, m[1]!, m[2]!)}`;
      if ((m = expr.match(/^\$workflows\.([^.]+)\.outputs\.(.+)$/))) return `$${varName(m[1]!, m[2]!)}`;
      if (mode !== "value") {
        const base = mode === "variable" ? "$$response" : "$$outputs.response";
        if (expr === "$statusCode") return `${base}.statusCode`;
        if ((m = expr.match(/^\$response\.body(#\/.*)?$/))) {
          // The expression resolver reads pointer segments of word characters only.
          if (m[1] && !/^#(?:\/\w+)+$/.test(m[1])) {
            problems.push(`${at}: the JSON pointer in \`${expr}\` has a segment Doc Detective can't read. Use segments of letters, digits, and underscores.`);
            return expr;
          }
          return `${base}.body${m[1] ?? ""}`;
        }
        if ((m = expr.match(/^\$response\.header\.(.+)$/))) return `${base}.headers.${m[1]!.toLowerCase()}`;
      }
      problems.push(`${at}: the runtime expression \`${expr}\` isn't supported here.`);
      return expr;
    };
    // A request value: a whole-string expression, `{$expr}` embedded in text,
    // or a structure of them.
    const value = (v: any, at: string): any => {
      if (typeof v === "string") {
        if (/^\$[a-zA-Z]/.test(v) && v.match(TOKEN)?.[0] === v) return token(v, "value", at);
        return v.replace(/\{(\$[^}]+)\}/g, (_x, expr) => token(expr, "value", at));
      }
      if (Array.isArray(v)) return v.map((item) => value(item, at));
      if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, item]) => [k, value(item, at)]));
      return v;
    };
    const condition = (text: string, at: string) => String(text).replace(TOKEN, (expr) => token(expr, "condition", at));
    const criterion = (c: any, at: string): string | undefined => {
      const type = typeof c?.type === "object" ? c.type.type : c?.type ?? "simple";
      // Escape each unescaped `/`, which would otherwise end the regex literal.
      if (type === "regex")
        return `${token(c.context, "condition", at)} matches /${String(c.condition).replace(/(?<!\\)((?:\\\\)*)\//g, "$1\\/")}/`;
      if (type !== "simple") return void problems.push(`${at}: \`${type}\` criteria aren't supported. Use \`simple\` or \`regex\`.`);
      return condition(c.condition, at);
    };

    // workflow.inputs → variables the reader supplies.
    const schema = resolveRef(doc, wf.inputs);
    for (const [name, prop] of Object.entries<any>(schema?.properties ?? {})) {
      const p = resolveRef(doc, prop);
      const input: ArazzoInput = { name: claim(varName(name), name, "input"), required: (schema.required ?? []).includes(name), workflowId: wfId };
      if (p?.description) input.description = p.description;
      if (p?.default !== undefined) input.default = p.default;
      if (!inputs.some((i) => i.name === input.name)) inputs.push(input);
    }

    // onSuccess / onFailure → onPass / onFail routing.
    const routing = (actions: any[] | undefined, kind: "onSuccess" | "onFailure", at: string) => {
      if (!actions?.length) return undefined;
      return actions.map((raw) => {
        const a = resolveRef(doc, raw);
        let entry: any;
        if (a.type === "end") entry = { stop: "test" };
        else if (a.type === "goto" && a.stepId && !a.workflowId) entry = { goToStep: a.stepId };
        else if (a.type === "retry" && kind === "onFailure" && !a.stepId && !a.workflowId) {
          entry = { retry: { limit: Math.max(1, a.retryLimit ?? 1) } };
          if (a.retryAfter) entry.retry.delay = Math.round(a.retryAfter * 1000);
        } else {
          const what = a.workflowId ? `a \`${a.type}\` action to \`workflowId\` \`${a.workflowId}\`` : a.type === "retry" ? `a \`retry\` action (Arazzo allows \`retry\` only in \`onFailure\`)` : `a \`${a.type}\` action`;
          problems.push(`${at}: \`${kind}\` has ${what}, which isn't supported.`);
          return {};
        }
        if (a.criteria?.length) entry = { if: a.criteria.map((c: any) => criterion(c, at)), ...entry };
        return entry;
      });
    };

    const steps = (wf.steps ?? []).map((s: any) => {
      const at = where(s.stepId);
      const step: any = { stepId: s.stepId };
      if (s.description) step.description = s.description;
      const http: any = {};
      step.httpRequest = http;

      // The operation: operationId (maybe source-qualified) or operationPath.
      let operation: { name?: string; operationId: string } | undefined;
      if (s.workflowId) problems.push(`${at}: steps that run another workflow (\`workflowId\` \`${s.workflowId}\`) aren't supported.`);
      else if (s.operationId) {
        const m = String(s.operationId).match(/^\$sourceDescriptions\.([^.]+)\.(.+)$/);
        operation = m ? { name: m[1]!, operationId: m[2]! } : { operationId: s.operationId };
      } else if (s.operationPath) {
        const m = String(s.operationPath).match(/^\{\$sourceDescriptions\.([^.]+)\.url\}#(.*)$/);
        const target = m && options.descriptions?.[m[1]!] ? pointer(options.descriptions[m[1]!], m[2]!) : undefined;
        if (target?.operationId) operation = { name: m![1]!, operationId: target.operationId };
        else problems.push(`${at}: \`operationPath\` \`${s.operationPath}\` doesn't lead to an operation with an \`operationId\` in a loaded description.`);
      } else problems.push(`${at}: the step needs an \`operationId\` or \`operationPath\`.`);
      if (operation) http.openApi = operation;

      // Parameters (workflow-level, overridden by the step's own).
      const params = new Map<string, any>();
      for (const raw of [...(wf.parameters ?? []), ...(s.parameters ?? [])]) {
        const p = resolveRef(doc, raw);
        params.set(`${p.in}:${p.name}`, p);
      }
      const request: any = {};
      const pathValues: Record<string, any> = {};
      const cookies: string[] = [];
      for (const p of params.values()) {
        const v = value(p.value, at);
        if (p.in === "query") (request.parameters ??= {})[p.name] = v;
        else if (p.in === "header") (request.headers ??= {})[p.name] = v;
        else if (p.in === "cookie") cookies.push(`${p.name}=${v}`);
        else if (p.in === "path") pathValues[p.name] = v;
        else problems.push(`${at}: parameter \`${p.name}\` has no supported \`in\` (\`query\`, \`header\`, \`path\`, or \`cookie\`).`);
      }
      if (cookies.length) (request.headers ??= {}).Cookie = cookies.join("; ");
      if (Object.keys(pathValues).length) {
        const found = operation && findOperation(options.descriptions, operation);
        if (!found) problems.push(`${at}: path parameters need the OpenAPI description loaded to build the URL.`);
        else {
          const server = String(found.description.servers?.[0]?.url ?? "").replace(/\/$/, "");
          // A literal value is encoded; a `$VAR` is substituted at run time, as is.
          const segment = (v: any) => (typeof v === "string" && /\$[A-Za-z_]/.test(v) ? v : encodeURIComponent(String(v)));
          http.url = server + found.path.replace(/\{([^}]+)\}/g, (x: string, name: string) => (Object.hasOwn(pathValues, name) ? segment(pathValues[name]) : x));
        }
      }

      // requestBody: payload, contentType, and replacements (JSON pointers into the payload).
      if (s.requestBody) {
        let body = value(structuredClone(s.requestBody.payload), at);
        for (const r of s.requestBody.replacements ?? []) {
          const keys = String(r.target).split("/").slice(1).map(unescape);
          // Own keys only, so a target can't reach (and write through) a prototype.
          const unsafe = keys.some((k) => k === "__proto__" || k === "constructor" || k === "prototype");
          const parent = unsafe
            ? undefined
            : keys.slice(0, -1).reduce((o: any, k) => (o && typeof o === "object" && Object.hasOwn(o, k) ? o[k] : undefined), body);
          if (!parent || typeof parent !== "object") problems.push(`${at}: replacement target \`${r.target}\` isn't in the payload.`);
          else parent[keys[keys.length - 1]!] = value(r.value, at);
        }
        if (body !== undefined) request.body = body;
        if (s.requestBody.contentType) (request.headers ??= {})["Content-Type"] = s.requestBody.contentType;
      }
      if (Object.keys(request).length) http.request = request;

      // successCriteria: `$statusCode <op> N` narrows statusCodes; the rest are assertions.
      let codes: number[] | undefined;
      const assertions: string[] = [];
      for (const c of s.successCriteria ?? []) {
        const m = (c?.type ?? "simple") === "simple" && String(c.condition).trim().match(/^\$statusCode\s*(==|!=|>=|<=|>|<)\s*(\d{3})$/);
        if (m) codes = (codes ?? STATUS_CODES).filter((code) => OPS[m[1]!]!(code, Number(m[2])));
        else {
          const text = criterion(c, at);
          if (text === undefined) continue;
          assertions.push(text);
          // Another status check: allow every code, and let the assertion decide.
          if (/\$statusCode\b/.test(String(c.condition)) && !codes) codes = STATUS_CODES;
        }
      }
      if (codes) http.statusCodes = codes;
      if (assertions.length) step.assertions = assertions;

      // step.outputs → variables.
      for (const [name, expr] of Object.entries<any>(s.outputs ?? {})) {
        const translated = token(String(expr), "variable", at);
        const variable = claim(varName(wfId, s.stepId, name), `${wfId}.${s.stepId}.${name}`, "step output");
        (step.variables ??= {})[variable] = translated;
        outputExpr.set(`${s.stepId}.${name}`, translated);
      }

      const onPass = routing(s.onSuccess ?? wf.successActions, "onSuccess", at);
      const onFail = routing(s.onFailure ?? wf.failureActions, "onFailure", at);
      if (onPass) step.onPass = onPass;
      if (onFail) step.onFail = onFail;
      return step;
    });
    if (!steps.length) problems.push(`${where()} has no steps.`);

    // workflow.outputs → variables, on the step that produces the value.
    for (const [name, expr] of Object.entries<any>(wf.outputs ?? {})) {
      const variable = claim(varName(wfId, name), `${wfId}.${name}`, "workflow output");
      const m = String(expr).match(/^\$steps\.([^.]+)\.outputs\.(.+)$/);
      const owner = m && steps.find((step: any) => step.stepId === m[1]);
      if (m && owner && outputExpr.has(`${m[1]}.${m[2]}`)) (owner.variables ??= {})[variable] = outputExpr.get(`${m[1]}.${m[2]}`);
      else if (steps.length) (steps[steps.length - 1].variables ??= {})[variable] = value(expr, `${where()} output \`${name}\``);
      outputs.push({ workflowId: wfId, name, variable });
    }

    const test: any = { testId: wfId };
    const description = wf.summary || wf.description;
    if (description) test.description = description;
    test.steps = steps;
    return test;
  });

  if (!ordered.length && !problems.length) problems.push("the document has no workflows.");
  if (problems.length) throw new ArazzoTranslationError(problems);

  // A workflow reads what its dependencies export, so they can't run at once.
  // A test-level `onFail` routes the spec, and the CLI runs a routed spec's
  // tests in order, even with `concurrentRunners`. `stop: "test"` is a test's
  // default on FAIL, so it changes nothing else.
  if (ordered.some((wf) => wf.dependsOn?.length)) for (const test of tests) test.onFail = [{ stop: "test" }];

  const spec: any = {};
  const title = doc.info?.title;
  if (title) spec.description = title;
  const openApi = sources.filter((s) => (s.type ?? "openapi") === "openapi").map((s) => ({ name: s.name, descriptionPath: s.url }));
  if (openApi.length) spec.openApi = openApi;
  spec.tests = tests;
  return { spec, inputs, outputs };
}

function findOperation(descriptions: Record<string, any> | undefined, op: { name?: string; operationId: string }) {
  for (const [name, description] of Object.entries(descriptions ?? {})) {
    if (op.name && op.name !== name) continue;
    for (const [path, item] of Object.entries<any>(description?.paths ?? {})) {
      for (const method of Object.keys(item ?? {})) {
        if (item[method]?.operationId === op.operationId) return { description, path, method };
      }
    }
  }
  return undefined;
}
