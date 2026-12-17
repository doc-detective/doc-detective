// Checks data against a JSON Schema in any host, for OpenAPI schemas and
// `response.schema` (ADR 01303). It interprets the schema rather than compiling
// it, so it also runs on a page whose Content Security Policy blocks that. One
// set of keywords covers OpenAPI 3.0, OpenAPI 3.1, and every draft since 04:
// where they differ, both forms work.
import { dereference, format as libraryFormats, validate } from "@cfworker/json-schema";
import { fullFormats } from "ajv-formats/dist/formats.js";
import { redactUrlForOutput } from "./helpers.js";

export { checkSchema, withoutCycles, withVariableTypes };

interface SchemaProblem {
  instancePath: string;
  schemaPath: string;
  keyword: string;
  message: string;
}

interface SchemaCheck {
  valid: boolean;
  errors?: SchemaProblem[] | string;
  /** Why the schema itself isn't valid, so nothing was checked. */
  invalidSchema?: string;
  /** A keyword the schema uses that can't be applied, so nothing was checked. */
  unsupported?: string;
}

// Everything in the process that uses the library shares its `format` map, so
// ajv-formats' formats go in beside its own, under a prefix.
const PREFIX = "doc-detective:";
for (const [name, format] of Object.entries<any>(fullFormats)) {
  if (format?.type === "number") continue; // INTEGERS
  const test = format === true ? () => true : (format.validate ?? format);
  libraryFormats[PREFIX + name] = typeof test === "function" ? test : (text: string) => test.test(text);
}
const PATTERN = `${PREFIX}pattern`;
libraryFormats[PATTERN] = (text: string) => {
  try {
    return !!new RegExp(text, "u");
  } catch {
    return false;
  }
};
// The library's formats see only strings. `float` and `double` allow any number.
const INTEGERS: Record<string, object> = {
  int32: { multipleOf: 1, minimum: -(2 ** 31), maximum: 2 ** 31 - 1 },
  int64: { multipleOf: 1 },
};

// What each keyword holds, as a schema for schemas. A keyword that isn't here is
// an annotation, and is left out before the check: an `example` with an `id`
// would otherwise read as an identifier.
const subschema = { $ref: "#" };
const schemaList = { type: "array", minItems: 1, items: subschema };
const schemaMap = { type: "object", additionalProperties: subschema };
const names = { type: "array", items: { type: "string" }, uniqueItems: true };
const count = { type: "integer", minimum: 0 };
const typeName = { enum: ["array", "boolean", "integer", "null", "number", "object", "string"] };
const keys = (value: object, ...list: string[]) => Object.fromEntries(list.map((key) => [key, value]));
const SUBSCHEMAS = keys(subschema, "additionalItems", "unevaluatedItems", "contains", "additionalProperties", "unevaluatedProperties", "propertyNames", "not", "if", "then", "else");
const SCHEMA_LISTS = keys(schemaList, "allOf", "anyOf", "oneOf", "prefixItems");
const SCHEMA_MAPS = {
  ...keys(schemaMap, "$defs", "definitions", "properties", "dependentSchemas"),
  patternProperties: { ...schemaMap, propertyNames: { format: PATTERN } },
  dependencies: { type: "object", additionalProperties: { anyOf: [subschema, names] } },
};
const VALUES = {
  ...keys({ type: "string" }, "$id", "$anchor", "$ref", "format"),
  type: { anyOf: [typeName, { type: "array", items: typeName, minItems: 1, uniqueItems: true }] },
  enum: { type: "array", minItems: 1 },
  const: true,
  default: true,
  required: names,
  dependentRequired: { type: "object", additionalProperties: names },
  ...keys({ type: "number" }, "minimum", "maximum"),
  ...keys({ type: ["number", "boolean"] }, "exclusiveMinimum", "exclusiveMaximum"),
  multipleOf: { type: "number", exclusiveMinimum: 0 },
  pattern: { type: "string", format: PATTERN },
  ...keys({ type: "boolean" }, "uniqueItems", "nullable"),
  ...keys(count, "maxLength", "minLength", "maxItems", "minItems", "maxProperties", "minProperties", "minContains", "maxContains"),
};
const SCHEMA_OF_SCHEMAS: any = {
  type: ["object", "boolean"],
  properties: { ...VALUES, ...SUBSCHEMAS, ...SCHEMA_LISTS, ...SCHEMA_MAPS, items: { anyOf: [subschema, schemaList] } },
};
// Keywords that check something, and that the validator doesn't apply.
const UNSUPPORTED = ["$dynamicRef", "$recursiveRef", "formatMinimum", "formatMaximum", "formatExclusiveMinimum", "formatExclusiveMaximum"];

const isObject = (value: any): boolean => typeof value === "object" && value !== null && !Array.isArray(value);
const mapValues = (map: object, change: (value: any, key: string) => any) =>
  Object.fromEntries(Object.entries(map).map(([key, value]) => [key, change(value, key)]));

/** `schema` with each subschema changed, and each annotation left out. */
function mapSchema(schema: any, change: (subschema: any, at: string[]) => any): any {
  const out: any = {};
  for (const [key, value] of Object.entries<any>(schema)) {
    if (Object.hasOwn(VALUES, key) || UNSUPPORTED.includes(key)) out[key] = value;
    else if (Object.hasOwn(SCHEMA_MAPS, key)) out[key] = !isObject(value) ? value : mapValues(value, (item, name) => (Array.isArray(item) ? item : change(item, [key, name])));
    else if (Object.hasOwn(SCHEMA_OF_SCHEMAS.properties, key)) out[key] = Array.isArray(value) ? value.map((item, i) => change(item, [key, String(i)])) : change(value, [key]);
  }
  return out;
}

const decodePointer = (pointer: string): string => {
  try {
    return decodeURIComponent(pointer);
  } catch {
    return pointer;
  }
};
const escapeKey = (key: string) => key.replace(/~/g, "~0").replace(/\//g, "~1");
const unescapeKey = (key: string) => key.replace(/~1/g, "/").replace(/~0/g, "~");

/** Where `schema` has a value its keyword doesn't allow, or undefined if it's valid. */
function invalidPlace(schema: any): string | undefined {
  if (matches(SCHEMA_OF_SCHEMAS, schema, SCHEMA_LOOKUP)) return undefined;
  // The deepest is the cause: `anyOf` and the like report their own place too.
  const depth = (place: string) => place.split("/").length;
  return problems(SCHEMA_OF_SCHEMAS, schema, SCHEMA_LOOKUP)
    .map(({ instancePath }) => instancePath)
    .sort((a, b) => depth(b) - depth(a))[0];
}

class InvalidSchema extends Error {}
const notAllowed = (place: string) => new InvalidSchema(`\`${place || "/"}\` has a value that isn't allowed there`);

/**
 * Finds what each `$ref` in `root` points to: a JSON Pointer to any place, an
 * `$id`, or an `$anchor`. The validator follows fewer, so `prepare` aims every
 * one at a copy of its target instead.
 */
function refResolver(root: any): (ref: string, from: any) => any {
  const bases = new Map<object, string>();
  const targets = new Map<string, any>();
  const identify = (node: any, base: string): string => {
    const identified = typeof node.$id === "string" && URL.canParse(node.$id, base);
    if (identified) base = new URL(node.$id, base).href.replace(/#$/, "");
    const note = (uri: string) => targets.has(uri) || targets.set(uri, node);
    if (identified || node === root) note(base);
    if (typeof node.$anchor === "string") note(`${base}#${node.$anchor}`);
    return base;
  };
  // Where a keyword holds a schema comes first: an `example` can repeat an identifier.
  const indexKeywords = (node: any, base: string): void => {
    if (!isObject(node) || bases.has(node)) return;
    base = identify(node, base);
    bases.set(node, base);
    mapSchema(node, (item) => indexKeywords(item, base));
  };
  // Then everywhere else. `isMap`: its keys are names, not keywords.
  const seen = new Set<object>();
  const index = (node: any, base: string, isMap = false): void => {
    if (!node || typeof node !== "object" || seen.has(node)) return;
    seen.add(node);
    if (bases.has(node)) base = bases.get(node)!;
    else if (!isMap) base = identify(node, base);
    bases.set(node, base);
    for (const [key, value] of Object.entries(node)) if (isMap || !Object.hasOwn(VALUES, key)) index(value, base, !isMap && Object.hasOwn(SCHEMA_MAPS, key));
  };
  indexKeywords(root, "schema:/");
  index(root, "schema:/");
  const checked = new Set<object>();
  const markChecked = (node: any): void => {
    if (!isObject(node) || checked.has(node)) return;
    checked.add(node);
    mapSchema(node, markChecked);
  };
  markChecked(root);
  return (ref, from) => {
    const [uri, fragment = ""] = (URL.canParse(ref, bases.get(from)) ? new URL(ref, bases.get(from)).href : "").split("#");
    const pointer = fragment.startsWith("/") ? decodePointer(fragment).slice(1).split("/").map(unescapeKey) : [];
    const start = targets.get(fragment && !pointer.length ? `${uri}#${decodePointer(fragment)}` : uri!);
    const found = pointer.reduce((value, key) => (value && typeof value === "object" && Object.hasOwn(value, key) ? value[key] : undefined), start);
    if (found === undefined) throw new InvalidSchema(`\`$ref\` points to \`${ref}\`, which isn't in the schema`);
    index(found, uri!);
    // No keyword led here, so nothing has checked it.
    if (!checked.has(found)) {
      const place = invalidPlace(found);
      if (place !== undefined) throw notAllowed(`${fragment}${place}`);
      markChecked(found);
    }
    return found;
  };
}

const UNEVALUATED = ["unevaluatedProperties", "unevaluatedItems"];
const ISOLATED = [...UNEVALUATED, "additionalProperties", "patternProperties", "propertyNames", "contains"];

/** `schema` in the form the validator reads, with what it says about the whole. */
function prepare(schema: any, isolate: string[] = []): { ready: any; unsupported?: string } {
  const resolve = refResolver(schema);
  const copies = new Map<any, string>();
  const $defs: Record<string, any> = {};
  let unsupported: string | undefined;

  const convert = (item: any): any => {
    if (!isObject(item)) return item;
    // A definition counts only where a `$ref` uses it, and `then` and `else` only with `if`.
    const used = Object.fromEntries(Object.entries(item).filter(([key]) => !["$id", "$anchor", "$defs", "definitions"].includes(key) && (item.if !== undefined || !["then", "else"].includes(key))));
    const { nullable, dependencies, ...out } = mapSchema(used, convert);
    unsupported ??= UNSUPPORTED.find((key) => Object.hasOwn(item, key));
    if (out.$ref !== undefined) {
      const target = resolve(out.$ref, item);
      let name = copies.get(target);
      if (name === undefined) {
        // Named first: the target can refer to itself.
        copies.set(target, (name = String(copies.size)));
        $defs[name] = convert(target);
      }
      out.$ref = `#/$defs/${name}`;
    }
    // OpenAPI 3.0: `nullable` adds null to `type`, and does nothing without one.
    if (nullable === true && out.type) out.type = [...new Set([out.type, "null"].flat())];
    // OpenAPI 3.0: a boolean says whether `minimum` or `maximum` itself is allowed.
    for (const [exclusive, limit] of [["exclusiveMinimum", "minimum"], ["exclusiveMaximum", "maximum"]] as const) {
      if (typeof out[exclusive] !== "boolean") continue;
      const bound = out[exclusive] ? out[limit] : undefined;
      delete out[exclusive];
      if (bound === undefined) continue;
      out[exclusive] = bound;
      delete out[limit];
    }
    const also: any[] = [];
    if (out.format !== undefined) {
      if (Object.hasOwn(INTEGERS, out.format)) also.push(INTEGERS[out.format]);
      out.format = PREFIX + out.format;
    }
    // Draft-07's `dependencies` is both keywords in one, and the validator reads
    // the map itself as a schema, with names such as `id` as its keywords.
    if (dependencies) {
      const split = Object.entries(dependencies);
      also.push(
        { dependentRequired: Object.fromEntries(split.filter(([, value]) => Array.isArray(value))) },
        { dependentSchemas: Object.fromEntries(split.filter(([, value]) => !Array.isArray(value))) }
      );
    }
    if (also.length) out.allOf = [...(out.allOf ?? []), ...also];
    // In `if`, the validator keeps a subschema from seeing what its parent evaluated,
    // and drops its errors, which can be too many for the engine on large data.
    return isolate.some((key) => out[key] !== undefined) ? { if: out, else: false } : out;
  };
  const ready = convert(schema);
  return { ready: copies.size ? { ...ready, $defs } : ready, unsupported };
}

type Lookup = Record<string, any>;
const target = (schema: any, lookup: Lookup) => lookup[schema.__absolute_ref__];
const SCHEMA_LOOKUP: Lookup = dereference(SCHEMA_OF_SCHEMAS);
const matches = (schema: any, data: any, lookup: Lookup) => validate(data, schema, "2020-12", lookup).valid;

// Keywords whose error only says that another error follows.
const WRAPPERS = new Set(["$ref", "properties", "patternProperties", "items", "prefixItems", "additionalItems", "allOf"]);
// Where the library's own words are wrong.
const REWORDED: Record<string, [string, string]> = {
  exclusiveMinimum: ["is less than", "is less than or equal to"],
  maxProperties: ["at least", "at most"],
  format: [PREFIX, ""],
  false: ["False boolean schema.", "No value is allowed here."],
};

function problems(schema: any, data: any, lookup: Lookup): SchemaProblem[] {
  const errors = validate(data, schema, "2020-12", lookup, false).errors;
  return errors.flatMap(({ instanceLocation, keywordLocation, keyword, error }, i) => {
    // A `false` schema comes right after the keyword that holds it, which says
    // more, unless it's a wrapper.
    const holder = keyword === "false" ? errors[i - 1] : undefined;
    if (WRAPPERS.has(keyword) || (holder && !WRAPPERS.has(holder.keyword))) return [];
    const place = keyword === "false" ? (holder?.keywordLocation ?? "#") : keywordLocation;
    return {
      instancePath: decodePointer(instanceLocation.slice(1)),
      schemaPath: place.replace(/\/dependantRequired$/, "/dependentRequired"),
      keyword,
      message: REWORDED[keyword] ? error.replace(...REWORDED[keyword]!) : error,
    };
  });
}

// What fails only once isolated, as `prepare` does it: an `unevaluated` keyword
// that can't count what its parent evaluated.
function unevaluatedProblems(isolated: any, data: any): SchemaProblem[] {
  const wrappers = problems(isolated, data, dereference(isolated)).filter(({ keyword }) => keyword === "if");
  // An author's own `if` around one reports it too.
  return wrappers
    .filter(({ schemaPath }) => !wrappers.some((other) => other.schemaPath !== schemaPath && other.schemaPath.startsWith(schemaPath.replace(/if$/, ""))))
    .map(({ instancePath, schemaPath }) => {
      const value = instancePath.split("/").slice(1).reduce((at, key) => at?.[unescapeKey(key)], data);
      const keyword = Array.isArray(value) ? "unevaluatedItems" : "unevaluatedProperties";
      return { instancePath, schemaPath: schemaPath.replace(/if$/, keyword), keyword, message: `Instance has ${Array.isArray(value) ? "an item" : "a property"} that \`${keyword}\` doesn't allow.` };
    });
}

// A missing body has no type, so a keyword about one type doesn't apply to it.
// Returns the keyword that refuses it, or undefined when the schema accepts one.
function refusesMissing(schema: any, lookup: Lookup): string | undefined {
  if (!isObject(schema)) return schema ? undefined : "false";
  const accepts = (item: any) => refusesMissing(item, lookup) === undefined;
  const refused: Record<string, () => boolean> = {
    type: () => true,
    enum: () => true,
    const: () => true,
    $ref: () => !accepts(target(schema, lookup)),
    allOf: () => !schema.allOf.every(accepts),
    anyOf: () => !schema.anyOf.some(accepts),
    oneOf: () => schema.oneOf.filter(accepts).length !== 1,
    not: () => accepts(schema.not),
    if: () => !accepts((accepts(schema.if) ? schema.then : schema.else) ?? true),
  };
  return Object.keys(refused).find((keyword) => keyword in schema && refused[keyword]!());
}

/** Fills each missing field of `data` that has a `default`, except under a keyword that only tries a schema out. */
function fillDefaults(schema: any, data: any, lookup: Lookup, branches: boolean): void {
  if (!isObject(schema) || typeof data !== "object" || data === null) return;
  const fill = (item: any, value: any) => fillDefaults(item, value, lookup, branches);
  if (schema.$ref !== undefined) fill(target(schema, lookup), data);
  for (const item of schema.allOf ?? []) fill(item, data);
  const set = (key: string | number, item: any) => {
    if (isObject(item) && item.default !== undefined && data[key] === undefined) data[key] = structuredClone(item.default);
  };
  if (Array.isArray(data)) {
    const tuple: any[] = Array.isArray(schema.items) ? schema.items : (schema.prefixItems ?? []);
    if (Array.isArray(schema.items)) tuple.forEach((item, i) => set(i, item));
    const rest = Array.isArray(schema.items) ? schema.additionalItems : schema.items;
    data.forEach((value, i) => fill(i < tuple.length ? tuple[i] : rest, value));
  } else {
    const properties = schema.properties ?? {};
    for (const key of Object.keys(properties)) set(key, properties[key]);
    for (const [key, item] of Object.entries<any>(schema.dependentSchemas ?? {})) if (Object.hasOwn(data, key)) fill(item, data);
    for (const key of Object.keys(data)) {
      const patterns = Object.keys(schema.patternProperties ?? {}).filter((pattern) => new RegExp(pattern, "u").test(key));
      if (Object.hasOwn(properties, key)) fill(properties[key], data[key]);
      for (const pattern of patterns) fill(schema.patternProperties[pattern], data[key]);
      if (!Object.hasOwn(properties, key) && !patterns.length) fill(schema.additionalProperties, data[key]);
    }
  }
  if (branches && schema.if !== undefined) fill(matches(schema.if, data, lookup) ? schema.then : schema.else, data);
}

const redactUrls = (text: string) => text.replace(/https?:\/\/[^\s"`]+/gi, (url) => redactUrlForOutput(url));

/** Checks `data`. With `useDefaults`, it first fills in the schema's defaults, in `data` itself. */
function checkSchema(schema: any, data: any, { useDefaults = false }: { useDefaults?: boolean } = {}): SchemaCheck {
  let ready: any;
  let strict: any;
  let lookup: Lookup;
  let strictLookup: Lookup;
  try {
    const place = invalidPlace(schema);
    if (place !== undefined) throw notAllowed(place);
    const prepared = prepare(schema);
    if (prepared.unsupported) return { valid: false, unsupported: prepared.unsupported };
    ready = prepared.ready;
    lookup = dereference(ready);
    strict = prepare(schema, ISOLATED).ready;
    strictLookup = dereference(strict);
  } catch (error: any) {
    return { valid: false, invalidSchema: redactUrls(String(error?.message ?? error)).replace(/\.$/, "") };
  }
  try {
    // Then again for `then` and `else`, as the check itself will read the filled data.
    if (useDefaults) for (const branches of [false, true]) fillDefaults(ready, data, lookup, branches);
    if (data === undefined) {
      const keyword = refusesMissing(ready, lookup);
      if (keyword === undefined) return { valid: true };
      return { valid: false, errors: [{ instancePath: "", schemaPath: keyword === "false" ? "#" : `#/${keyword}`, keyword, message: "There's no body, and the schema needs one." }] };
    }
    // The verdict first, which stops early: collecting the problems of a branch
    // that doesn't matter can run out of stack on large data.
    if (matches(strict, data, strictLookup)) return { valid: true };
    const errors = problems(ready, data, lookup);
    return { valid: false, errors: errors.length ? errors : unevaluatedProblems(prepare(schema, UNEVALUATED).ready, data) };
  } catch (error: any) {
    return { valid: false, errors: redactUrls(String(error?.message ?? error)) };
  }
}

/**
 * `body` with the number or boolean type `schema` asks for in each value that
 * came from a variable, at `paths`: variables hold only text. Undefined unless
 * that makes the whole body match. Only text that converts back to itself counts,
 * so `007` and a number too long to hold stay text, and the mismatch stands.
 */
function withVariableTypes(schema: any, body: any, paths: string[][]): any {
  if (!paths.length || !body || typeof body !== "object") return undefined;
  const { errors } = checkSchema(schema, body);
  if (!Array.isArray(errors)) return undefined;
  const wrongType = new Set(errors.filter(({ keyword }) => keyword === "type").map(({ instancePath }) => instancePath));
  const typed = structuredClone(body);
  for (const path of paths) {
    if (!wrongType.has(path.map((key) => `/${escapeKey(key)}`).join(""))) continue;
    const key = path[path.length - 1]!;
    const parent = path.slice(0, -1).reduce((value, name) => value[name], typed);
    const text = parent[key];
    if (typeof text !== "string") continue;
    if (text === "true" || text === "false") parent[key] = text === "true";
    else if (Number.isFinite(Number(text)) && String(Number(text)) === text) parent[key] = Number(text);
  }
  return checkSchema(schema, typed).valid ? typed : undefined;
}

/**
 * A recursive schema dereferences to an object cycle, which can't be checked.
 * Returns a copy where each repeated schema is a `$ref` to its first place. A
 * schema with no cycle comes back as it is.
 */
function withoutCycles(schema: any): any {
  try {
    JSON.stringify(schema);
    return schema;
  } catch {
    // It has one.
  }
  const places = new Map<object, string>();
  const walk = (node: any, place: string): any => {
    if (!isObject(node)) return node;
    if (places.has(node)) return { $ref: places.get(node) };
    places.set(node, place);
    // Every `$ref` is from the root now, so an `$id` would only mislead it.
    const { $id, $anchor, ...copy } = mapSchema(node, (item, at) => walk(item, [place, ...at.map((key) => encodeURIComponent(escapeKey(key)))].join("/")));
    return copy;
  };
  return walk(schema, "#");
}
