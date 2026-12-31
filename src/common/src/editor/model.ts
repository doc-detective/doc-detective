// The test editor's pure logic (ADR 01270): form fields derived from the v3
// source schemas, validation errors as sentences, and one-line step summaries.
// No DOM here, so it runs and is tested in Node; element.js draws it.

/** Source schemas by key, such as `dragAndDrop_v3`, with their `$ref`s intact. */
export type Schemas = Record<string, any>;

export type FieldKind = "string" | "number" | "boolean" | "enum" | "object" | "objects" | "map" | "list" | "variants" | "json";

export interface Field {
  kind: FieldKind;
  /** The resolved schema: `$ref`s followed, sibling keywords such as `description` kept. */
  schema: any;
  /** The schema key that the schema's own local `$ref`s resolve against. */
  file: string;
  /** For `variants`: one field per form the value can take. */
  options?: (Field & { label: string })[];
  /** For `object`: keys the value holds exactly one of, such as an annotation's type. */
  oneOf?: string[];
}

export interface EditorError {
  /** JSON pointer of the value the error is about. */
  path: string;
  message: string;
}

const TYPE_LABELS: Record<string, string> = {
  string: "Text",
  enum: "Choice",
  number: "Number",
  boolean: "Yes or no",
  list: "List",
  object: "Fields",
  objects: "List",
  map: "Fields",
  json: "JSON",
};

/** Follows `$ref`s (local or `<key>.schema.json#/...`). Keywords beside a `$ref` override the target's. */
function deref(schemas: Schemas, schema: any, file: string): { schema: any; file: string } {
  while (schema && typeof schema === "object" && typeof schema.$ref === "string") {
    const { $ref, ...rest } = schema;
    const [filePart, pointer = ""] = $ref.split("#");
    const key = filePart ? filePart.replace(/\.schema\.json$/, "") : file;
    let target = schemas[key];
    if (!target) throw new Error(`Couldn't resolve \`${$ref}\`.`);
    for (const seg of pointer.split("/").filter(Boolean)) target = target[seg.replace(/~1/g, "/").replace(/~0/g, "~")];
    schema = { ...target, ...rest };
    file = key;
  }
  return { schema, file };
}

const shapes = (s: any) => s && ("type" in s || "properties" in s || "enum" in s || "const" in s || "anyOf" in s || "oneOf" in s || "allOf" in s);
const requiresOneKey = (b: any) => b && Array.isArray(b.required) && b.required.length === 1 && Object.keys(b).every((k) => k === "type" || k === "required");
/** An object schema that only requires keys: `required`, or a union of branches that each require one. */
const isGuard = (s: any) =>
  !!s &&
  (s.type === undefined || s.type === "object") &&
  ("required" in s || "anyOf" in s || "oneOf" in s) &&
  Object.keys(s).every((k) => ["type", "title", "description", "$comment", "required", "anyOf", "oneOf"].includes(k)) &&
  [...(s.anyOf || []), ...(s.oneOf || [])].every(requiresOneKey);

/** Describes how the editor draws a value with this schema. */
const LOCATOR_KEYS = ["selector", "elementText", "elementId", "elementTestId", "elementClass", "elementAttribute", "elementAria", "elementImage"];
const BOX_KEYS = ["x", "y", "width", "height"];

/** The value after a "Pick on the page": a locator's other options stay, but a
 * crop box is replaced, since a box and an element can't mix (ADR 01316). */
export function mergePickedLocator(current: any, locator: any): any {
  const next = structuredClone(locator);
  if (!current || typeof current !== "object" || !next || typeof next !== "object") return next;
  if (BOX_KEYS.some((k) => k in current)) return next;
  return { ...Object.fromEntries(Object.entries(current).filter(([k]) => !LOCATOR_KEYS.includes(k))), ...next };
}

export function fieldFor(schemas: Schemas, raw: any, file: string): Field {
  let { schema, file: at } = deref(schemas, raw, file);
  // An allOf of guards (`not`, `if`, required keys) around one shape draws as
  // that shape, with the guards' required keys, and a one-of-these-keys guard as `oneOf`.
  if (schema.allOf && !("type" in schema || "anyOf" in schema || "oneOf" in schema || "properties" in schema)) {
    const all = schema.allOf.map((p: any) => deref(schemas, p, at));
    const guards = all.filter((p: any) => isGuard(p.schema));
    const parts = all.filter((p: any) => shapes(p.schema) && !guards.includes(p));
    if (parts.length === 1) {
      const { allOf, ...outer } = schema;
      const f = fieldFor(schemas, { ...parts[0].schema, ...outer }, parts[0].file);
      for (const { schema: g } of guards) {
        if (g.required) f.schema = { ...f.schema, required: [...(f.schema.required || []), ...g.required] };
        if (g.oneOf) f.oneOf = g.oneOf.map((b: any) => b.required[0]);
      }
      return f;
    }
  }
  const union = schema.anyOf || schema.oneOf;
  if (union) {
    const branches = union.map((b: any) => deref(schemas, b, at)).filter((b: any) => shapes(b.schema));
    const { anyOf, oneOf, ...outer } = schema;
    if (branches.length === 1) return fieldFor(schemas, { ...branches[0].schema, ...outer }, branches[0].file);
    if (branches.length > 1) {
      const options = branches.map((b: any) => {
        const f = fieldFor(schemas, b.schema, b.file);
        return { ...f, label: b.schema.title || TYPE_LABELS[f.kind] };
      });
      return { kind: "variants", schema, file: at, options };
    }
  }
  return { kind: kindOf(schemas, schema, at), schema, file: at };
}

function kindOf(schemas: Schemas, s: any, file: string): FieldKind {
  if (Array.isArray(s.enum)) return "enum";
  if (s.type === "string") return "string";
  if (s.type === "integer" || s.type === "number") return "number";
  if (s.type === "boolean") return "boolean";
  if (s.type === "array" && s.items && deref(schemas, s.items, file).schema.type === "string") return "list";
  if (s.type === "array" && s.items && fieldFor(schemas, s.items, file).kind === "object") return "objects";
  if (s.properties && (s.type === "object" || !s.type)) return "object";
  if (s.type === "object" && s.additionalProperties && typeof s.additionalProperties === "object") return "map";
  return "json";
}

/** The field for an action's value, from `<action>_v3`. */
export function actionField(schemas: Schemas, action: string): Field {
  return fieldFor(schemas, { $ref: `${action}_v3.schema.json#` }, "step_v3");
}

/** The shared step options from `step_v3`, `description` and `stepId` first. Result-only keys are left out. */
export function commonOptions(schemas: Schemas): [string, Field][] {
  const props = schemas.step_v3.components.schemas.common.properties;
  const names = ["description", "stepId", ...Object.keys(props).filter((n) => n !== "description" && n !== "stepId")];
  return names
    .filter((n) => n !== "$schema")
    .map((n): [string, Field] => [n, fieldFor(schemas, props[n], "step_v3")])
    .filter(([, f]) => !f.schema.readOnly);
}

/** Which of a `variants` field's options the value takes. */
export function variantIndex(field: Field, value: any): number {
  const fits = (kind: FieldKind) =>
    kind === "json" ||
    (kind === "list" || kind === "objects" ? Array.isArray(value)
      : kind === "object" || kind === "map" ? !!value && typeof value === "object" && !Array.isArray(value)
      : kind === "enum" || kind === "string" ? typeof value === "string"
      : typeof value === kind);
  const opts = field.options!;
  const keys = value && typeof value === "object" ? Object.keys(value) : [];
  const exact = opts.findIndex((o) => fits(o.kind) && (o.kind !== "object" || keys.every((k) => k in o.schema.properties)));
  return exact >= 0 ? exact : Math.max(0, opts.findIndex((o) => fits(o.kind)));
}

const isUnion = (e: any) => e.keyword === "anyOf" || e.keyword === "oneOf";
const under = (path: string, base: string) => path === base || path.startsWith(base + "/");

/**
 * Turns Ajv errors into one sentence per problem. Where a path reports an
 * anyOf/oneOf failure, the branches' own errors at that path (missing keys,
 * wrong type) are dropped, and the summary is dropped too when an error below
 * it says what's wrong.
 */
export function toEditorErrors(errors: any[]): EditorError[] {
  const unions = new Set(errors.filter(isUnion).map((e) => e.instancePath));
  let kept = errors.filter((e) => !unions.has(e.instancePath) || isUnion(e) || e.keyword === "errorMessage");
  kept = kept.filter((e) => !isUnion(e) || !kept.some((o) => o !== e && under(o.instancePath, e.instancePath) && (o.instancePath !== e.instancePath || !isUnion(o))));
  const seen = new Set<string>();
  const out: EditorError[] = [];
  for (const e of kept) {
    const path = e.keyword === "required" ? `${e.instancePath}/${e.params.missingProperty}` : e.instancePath;
    const message = sentence(path, e);
    if (seen.has(path + "\n" + message)) continue;
    seen.add(path + "\n" + message);
    out.push({ path, message });
  }
  return out;
}

const TYPE_WORDS: Record<string, string> = {
  string: "text",
  number: "a number",
  integer: "a whole number",
  boolean: "`true` or `false`",
  object: "an object",
  array: "a list",
  null: "`null`",
};

function sentence(path: string, e: any): string {
  const segs = path.split("/").slice(1).map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"));
  const last = segs[segs.length - 1];
  const name = last === undefined ? "" : /^\d+$/.test(last) && segs.length > 1 ? `${segs[segs.length - 2]}[${last}]` : last;
  const s = name ? `\`${name}\`` : "The value";
  const p = e.params;
  const tick = (v: any) => `\`${typeof v === "string" ? v : JSON.stringify(v)}\``;
  let text: string;
  switch (e.keyword) {
    case "required": text = `${s} is required`; break;
    case "minimum": text = `${s} must be ${p.limit} or more`; break;
    case "maximum": text = `${s} must be ${p.limit} or less`; break;
    case "exclusiveMinimum": text = `${s} must be more than ${p.limit}`; break;
    case "exclusiveMaximum": text = `${s} must be less than ${p.limit}`; break;
    case "type": text = `${s} must be ${String(p.type).split(",").map((t) => TYPE_WORDS[t] || t).join(" or ")}`; break;
    case "enum": text = `${s} must be one of ${p.allowedValues.map(tick).join(", ")}`; break;
    case "const": text = `${s} must be ${tick(p.allowedValue)}`; break;
    case "additionalProperties": text = `${s} doesn't take the key ${tick(p.additionalProperty)}`; break;
    case "minLength": text = p.limit === 1 ? `${s} can't be empty` : `${s} must be at least ${p.limit} characters long`; break;
    case "maxLength": text = `${s} must be at most ${p.limit} characters long`; break;
    case "minItems": text = p.limit === 1 ? `${s} needs at least one item` : `${s} needs at least ${p.limit} items`; break;
    case "maxItems": text = `${s} takes at most ${p.limit} items`; break;
    case "pattern": text = `${s} must match the pattern ${tick(p.pattern)}`; break;
    case "format": text = `${s} must be a valid ${p.format}`; break;
    case "anyOf":
    case "oneOf":
      text = Array.isArray(p.passingSchemas) ? `${s} matches more than one of its allowed forms` : `${s} doesn't match any of its allowed forms`;
      break;
    default: text = `${s} ${e.message}`;
  }
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

/** Validates a clone with a compiled validator, so defaults and coercions don't leak into the value. */
export function validateWith(validate: ((data: any) => boolean) & { errors?: any[] | null }, value: any): { valid: boolean; errors: EditorError[] } {
  const valid = !!validate(structuredClone(value));
  return { valid, errors: valid ? [] : toEditorErrors(validate.errors!) };
}

/** A step in one line of plain language. */
export function describeStep(step: any): string {
  const target = (t: any): string => {
    if (typeof t === "string") return `“${t}”`;
    if (!t || typeof t !== "object") return "the element";
    if (t.elementText) return `“${t.elementText}”`;
    if (t.elementTestId) return `test ID \`${t.elementTestId}\``;
    if (t.elementId) return `ID \`${t.elementId}\``;
    if (t.elementAria) return `label “${t.elementAria}”`;
    if (t.selector) return `\`${t.selector}\``;
    if (t.elementClass) return `class \`${([] as string[]).concat(t.elementClass).join(" ")}\``;
    return "the element";
  };
  const KEYS: Record<string, string> = { $ENTER$: "Enter", $TAB$: "Tab", $ESCAPE$: "Escape" };
  const keys = (k: any): string =>
    ([] as string[])
      .concat(k)
      .map((part, i) =>
        KEYS[part]
          ? `${i ? "then " : ""}${KEYS[part]}`
          : part === "$PASSWORD"
            ? "the `PASSWORD` variable"
            : `“${part}”`
      )
      .join(", ");
  const action = actionOf(step);
  const value = step && step[action];
  switch (action) {
    case "goTo":
      return `Go to ${typeof value === "string" ? value : value.url}`;
    case "click":
      return `Click ${target(value)}`;
    case "type":
      return typeof value === "object" && !Array.isArray(value)
        ? `Type ${keys(value.keys)}${Array.isArray(value.keys) && value.keys.length > 1 ? "," : ""} into ${target(value)}`
        : `Type ${keys(value)}`;
    case "find":
      return `Find ${target(value)}${value && value.click ? " and click it" : ""}`;
    case "screenshot":
      return "Take a screenshot";
    case "checkLink":
      return `Check the link ${typeof value === "string" ? value : value.url}`;
    default:
      return `${action || "Empty"} step`;
  }
}

const actionOf = (step: any): string => Object.keys(step || {}).find((k) => !/^(stepId|description|variables|outputs)$/.test(k)) || "";

// ADR 01270's rating table, strongest first. A `selector` of the form `tag[name=…]` is a field name.
const LOCATOR_KINDS: [string, string, string][] = [
  ["elementTestId", "Test ID", "Recommended"],
  ["elementId", "ID", "Good"],
  ["elementText", "Text", "Readable"],
  ["elementAria", "Label", "Good"],
  ["selector", "CSS", "Fragile"],
  ["elementClass", "Class", "Fragile"],
];
const FIELD_NAME = /^[a-z][\w-]*\[name=[^\]]+\]$/i;

function locate(locator: any): { kind: string; value: string; rating: string } | null {
  if (typeof locator === "string") locator = { elementText: locator };
  if (!locator || typeof locator !== "object") return null;
  const hit = LOCATOR_KINDS.find(([key]) => locator[key]);
  if (!hit) return null;
  const value = ([] as string[]).concat(locator[hit[0]]).join(" ");
  return hit[0] === "selector" && FIELD_NAME.test(value) ? { kind: "Field name", value, rating: "Good" } : { kind: hit[1], value, rating: hit[2] };
}

/** How a locator finds its element, in words, with its rating (ADR 01270). A bare string is text. Null without a locator. */
export function rateLocator(locator: any): { kind: string; rating: string } | null {
  const found = locate(locator);
  return found && { kind: found.kind, rating: found.rating };
}

const TEXT_ELEMENT_ACTIONS = ["click", "find"];
const STRING_TARGET_ACTIONS = ["goTo", "checkLink", "runShell", "screenshot"];

/**
 * What a step acts on, for its row's second line: the element's locator with
 * its kind and rating, or for a step with no element its URL, command, or path.
 */
export function stepTarget(step: any): { kind?: string; value: string; rating?: string } | null {
  const action = actionOf(step);
  const value = step && step[action];
  if (typeof value === "string") {
    if (TEXT_ELEMENT_ACTIONS.includes(action)) return locate(value);
    return STRING_TARGET_ACTIONS.includes(action) ? { value } : null;
  }
  if (!value || typeof value !== "object") return null;
  const found = locate(action === "dragAndDrop" ? value.source : action === "screenshot" ? value.crop : value);
  if (found) return found;
  const target = value.url ?? value.command ?? value.path;
  return typeof target === "string" ? { value: target } : null;
}

export interface PickerAction {
  name: string;
  key: string;
  desc: string;
  /** For an action on an element: the step's starting value, and the path under the step that a pick fills. */
  pick?: { value: any; path: string };
}

const A = (name: string, key: string, desc: string, pick?: PickerAction["pick"]): PickerAction => ({ name, key, desc, ...(pick && { pick }) });
const FIND = A("Check it’s on the page", "find", "Fails the test if the docs and the page drift apart.", { value: {}, path: "/find" });
const CLICK = A("Click", "click", "Clicks like a person would.", { value: {}, path: "/click" });
const WAIT = A("Wait", "wait", "Pauses for a set time, or until the page settles.");

/** The action picker's categories (ADR 01283). Suggested repeats actions from the others. */
export const ACTION_GROUPS: { name: string; actions: PickerAction[] }[] = [
  {
    name: "Suggested",
    actions: [FIND, A("Screenshot it", "screenshot", "A cropped image for the docs, checked on later runs.", { value: {}, path: "/screenshot/crop" }), CLICK, WAIT],
  },
  {
    name: "Elements",
    actions: [
      FIND,
      CLICK,
      A("Type", "type", "Types text or keys into a field.", { value: { keys: [""] }, path: "/type" }),
      A("Drag and drop", "dragAndDrop", "Drags one element onto another.", { value: { source: "", target: "" }, path: "/dragAndDrop/source" }),
      A("Upload a file", "upload", "Sets a file on a file input.", { value: { path: "" }, path: "/upload" }),
      A("Swipe", "swipe", "Scrolls like a finger on a touch screen."),
    ],
  },
  {
    name: "Page",
    actions: [A("Go to a page", "goTo", "Opens a URL."), A("Check a link", "checkLink", "Fails if a URL doesn’t answer."), WAIT],
  },
  {
    name: "Screenshots and video",
    actions: [
      A("Screenshot", "screenshot", "The page or one element, checked on later runs."),
      A("Annotate", "annotate", "Highlights, callouts, or blurs for the next screenshots.", { value: { add: [{ outline: "" }] }, path: "/annotate/add/0/outline" }),
      A("Start a video", "record", "Records the steps that follow."),
      A("Stop the video", "stopRecord", "Ends the video a record step started."),
    ],
  },
  {
    name: "Code and APIs",
    actions: [
      A("Run a command", "runShell", "Runs a shell command and checks its output."),
      A("Run code", "runCode", "Runs JavaScript, Python, or Bash."),
      A("Run a script in the page", "runBrowserScript", "Runs JavaScript in the browser."),
      A("Send an HTTP request", "httpRequest", "Calls an API and checks the response."),
      A("Mock a request", "mockRequest", "Answers the page’s requests with your data."),
      A("Check a file", "checkFile", "Fails if a file is missing or differs."),
    ],
  },
  {
    name: "Session and data",
    actions: [
      A("Save sign-in state", "saveState", "Saves cookies and storage for later tests."),
      A("Load sign-in state", "loadState", "Starts signed in from a saved state."),
      A("Save a cookie", "saveCookie", "Saves one cookie to a file or variable."),
      A("Load a cookie", "loadCookie", "Restores a saved cookie."),
      A("Load variables", "loadVariables", "Reads variables from a .env file."),
      A("Include steps", "includeSteps", "Runs the steps of another test here."),
    ],
  },
  {
    name: "Apps and windows",
    actions: [
      A("Open an app or browser", "startSurface", "Starts another browser, a desktop app, or a mobile app."),
      A("Close it", "closeSurface", "Closes an app or browser this test opened."),
    ],
  },
];

/** Every action outside Suggested whose name, key, or description holds the query, case ignored. */
export function searchActions(query: string): PickerAction[] {
  const q = query.trim().toLowerCase();
  return [...new Set(ACTION_GROUPS.slice(1).flatMap((g) => g.actions))].filter((a) => `${a.name} ${a.key} ${a.desc}`.toLowerCase().includes(q));
}

/**
 * Where a new step goes (ADR 01284): before the next step during a run, else
 * after the open step, else at the end of the test's `count` steps.
 */
export function insertionPoint({ next = null, open = null, count }: { next?: number | null; open?: number | null; count: number }): number {
  if (next != null) return next;
  if (open != null) return open + 1;
  return count;
}
