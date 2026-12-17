// The one JSON Schema checker every host uses (ADR 01303): OpenAPI 3.0 and 3.1
// schemas, and `response.schema`. It interprets the schema, so it also runs on a
// page whose policy blocks compiling code.
import assert from "node:assert/strict";
import _Ajv from "ajv";
import _Ajv2020 from "ajv/dist/2020.js";
import _addFormats from "ajv-formats";
import { checkSchema, withoutCycles, withVariableTypes } from "../dist/core/portable/schemaCheck.js";

const Ajv = _Ajv.default ?? _Ajv;
const Ajv2020 = _Ajv2020.default ?? _Ajv2020;
const addFormats = _addFormats.default ?? _addFormats;

const valid = (schema, data) => {
  const result = checkSchema(schema, data);
  assert.equal(result.invalidSchema, undefined, result.invalidSchema);
  assert.equal(result.unsupported, undefined);
  return result.valid;
};

describe("checkSchema", function () {
  describe("JSON Schema 2020-12 keywords", function () {
    it("leaves a field unevaluated when the `anyOf` branch that names it fails", function () {
      const schema = { unevaluatedProperties: false, anyOf: [{}, { patternProperties: { "^a$": { type: "number" } } }] };
      assert.equal(valid(schema, { a: 1 }), true);
      assert.equal(valid(schema, { a: "x" }), false);
    });

    it("doesn't count what a parent evaluated toward a subschema's own unevaluated keywords", function () {
      for (const schema of [
        { $defs: { p: { properties: { a: {} } } }, $ref: "#/$defs/p", allOf: [{ unevaluatedProperties: false }] },
        { allOf: [{ properties: { a: {} } }], if: true, then: { unevaluatedProperties: false } },
      ]) {
        assert.equal(valid(schema, { a: 1 }), false, JSON.stringify(schema));
        const [{ instancePath, schemaPath, keyword, message }] = checkSchema(schema, { a: 1 }).errors;
        assert.deepEqual([instancePath, keyword, message], ["", "unevaluatedProperties", "Instance has a property that `unevaluatedProperties` doesn't allow."]);
        assert.match(schemaPath, /^#\/(then|allOf\/0)\/unevaluatedProperties$/);
        assert.equal(valid(schema, {}), true);
      }
      // Named where it is, under a parent with its own closed keyword.
      const nested = { $defs: { p: { properties: { a: {} } } }, additionalProperties: false, properties: { pet: { $ref: "#/$defs/p", allOf: [{ unevaluatedProperties: false }] } } };
      assert.deepEqual(checkSchema(nested, { pet: { a: 1 } }).errors, [
        { instancePath: "/pet", schemaPath: "#/properties/pet/allOf/0/unevaluatedProperties", keyword: "unevaluatedProperties", message: "Instance has a property that `unevaluatedProperties` doesn't allow." },
      ]);
      assert.equal(valid({ allOf: [{ prefixItems: [{}] }], if: true, then: { unevaluatedItems: false } }, [1]), false);
      const $defs = { x: { $id: "addr", properties: { a: {} }, unevaluatedProperties: false } };
      for (const $ref of ["addr", "#/$defs/x"]) {
        assert.equal(valid({ $defs, properties: { n: { $ref }, m: { $ref: "addr" } }, unevaluatedProperties: false }, { n: { a: 1 } }), true);
        assert.equal(valid({ $defs, properties: { n: { $ref }, m: { $ref: "addr" } }, unevaluatedProperties: false }, { n: { b: 1 } }), false);
      }
      // And the parent still counts what the subschema evaluated.
      assert.equal(valid({ allOf: [{ properties: { a: {} }, unevaluatedProperties: { type: "string" } }], unevaluatedProperties: false }, { a: 1, b: "x" }), true);
    });

    const cases = {
      dependentRequired: [{ dependentRequired: { card: ["cvc"] } }, { card: "4", cvc: "1" }, { card: "4" }],
      dependentSchemas: [{ dependentSchemas: { a: { required: ["b"] } } }, { a: 1, b: 2 }, { a: 1 }],
      prefixItems: [{ prefixItems: [{ type: "string" }] }, ["a", 5], [5]],
      "items after prefixItems": [{ prefixItems: [{ type: "string" }], items: false }, ["a"], ["a", 5]],
      unevaluatedProperties: [{ allOf: [{ properties: { a: {} } }], unevaluatedProperties: false }, { a: 1 }, { a: 1, b: 1 }],
      unevaluatedItems: [{ allOf: [{ prefixItems: [{}] }], unevaluatedItems: false }, [1], [1, 2]],
      minContains: [{ contains: { type: "string" }, minContains: 2 }, ["a", "b"], ["a", 1]],
      maxContains: [{ contains: { type: "string" }, maxContains: 1 }, ["a", 1], ["a", "b"]],
    };
    for (const [name, [schema, good, bad]] of Object.entries(cases)) {
      it(`enforces ${name}`, function () {
        assert.equal(valid(schema, good), true);
        assert.equal(valid(schema, bad), false);
      });
    }

    it("accepts `$schema` for any draft", function () {
      for (const $schema of ["https://json-schema.org/draft/2020-12/schema", "http://json-schema.org/draft-07/schema#", "http://json-schema.org/draft-04/schema#"])
        assert.equal(valid({ $schema, type: "object" }, {}), true);
    });
  });

  describe("OpenAPI 3.0 forms", function () {
    it("reads a boolean exclusiveMinimum and exclusiveMaximum as OpenAPI 3.0 does", function () {
      const schema = { minimum: 0, exclusiveMinimum: true, maximum: 5, exclusiveMaximum: false };
      assert.deepEqual([0, 1, 5, 6].map((n) => valid(schema, n)), [false, true, true, false]);
      assert.equal(valid({ maximum: 5, exclusiveMaximum: true }, 5), false);
      assert.equal(valid({ exclusiveMinimum: true }, 0), true);
    });

    it("allows null for `nullable` with a type, and not without one", function () {
      assert.equal(valid({ type: "string", nullable: true }, null), true);
      assert.equal(valid({ type: "string", nullable: false }, null), false);
      assert.equal(valid({ nullable: true, allOf: [{ type: "string" }] }, null), false);
      assert.equal(valid({ nullable: true, allOf: [{ type: "string" }] }, "a"), true);
      assert.equal(valid({ type: "string", nullable: true, enum: ["a"] }, null), false);
      assert.equal(valid({ type: "string", nullable: true, enum: ["a", null] }, null), true);
    });

    it("keeps draft-07 array `items`, `additionalItems`, and `dependencies`", function () {
      assert.equal(valid({ items: [{ type: "string" }], additionalItems: false }, ["a"]), true);
      assert.equal(valid({ items: [{ type: "string" }], additionalItems: false }, ["a", "b"]), false);
      assert.equal(valid({ items: { type: "string" }, additionalItems: false }, ["a", "b"]), true);
      assert.equal(valid({ dependencies: { a: ["b"] } }, { a: 1 }), false);
      assert.equal(valid({ dependencies: { a: { required: ["b"] } } }, { a: 1 }), false);
      // Names that are keywords too.
      const named = { definitions: { f: { required: ["z"] } }, dependencies: { id: ["name"], type: { $ref: "#/definitions/f" }, format: ["z"] } };
      assert.deepEqual([{ id: 1, name: 1 }, { id: 1 }, { type: 1, z: 1 }, { type: 1 }, { format: 1 }].map((data) => valid(named, data)), [true, false, true, false, false]);
      const both = { properties: { a: { dependencies: { id: ["name"] } }, b: { dependencies: { id: ["name"] } } } };
      assert.equal(valid(both, { a: { id: 1, name: 1 } }), true);
    });
  });

  it("enforces formats as ajv-formats does, integer formats included, and ignores one it doesn't know", function () {
    const ajv = new Ajv({ strictSchema: false, logger: false });
    addFormats(ajv);
    const values = ["2026-12-17", "2026-12-17T10:00:00Z", "a@b.co", "3f2b8c1e-9a4d-4e6f-8b1a-2c3d4e5f6a7b", "1.2.3.4", "YWJj", "", "x y", "https://a.test/", "/a/b", "P1D", "(", 5, 2.5, 3.00000001, 2.9999999, -0.0000001, 3e9, 1e30];
    const formats = ["date", "date-time", "time", "email", "uuid", "ipv4", "ipv6", "byte", "uri", "uri-reference", "json-pointer", "duration", "regex", "int32", "int64", "float", "double", "password", "binary", "hostname", "shoe-size"];
    for (const format of formats) {
      for (const value of values) {
        assert.equal(valid({ format }, value), ajv.compile({ format })(value), `${format}: ${JSON.stringify(value)}`);
      }
    }
  });

  it("checks multipleOf exactly", function () {
    assert.equal(valid({ multipleOf: 0.01 }, 19.99), true);
    assert.equal(valid({ multipleOf: 0.01 }, 19.999), false);
  });

  it("counts only a body's own fields for `required`", function () {
    assert.equal(valid({ required: ["toString"] }, {}), false);
  });

  describe("references", function () {
    it("follows `$ref` to names that need escaping", function () {
      for (const name of ["a b", "$x", "é", "a/b", "{id}", "a%b", "a%41", "~t", "q?"]) {
        const pointer = encodeURIComponent(name.replace(/~/g, "~0").replace(/\//g, "~1"));
        const schema = { properties: { [name]: { type: "string" }, z: { $ref: `#/properties/${pointer}` } } };
        assert.equal(valid(schema, { z: "a" }), true, name);
        assert.equal(valid(schema, { z: 5 }), false, name);
      }
    });

    it("follows `$ref` to an `$id`, absolute or relative, and to an `$anchor`", function () {
      for (const schema of [
        { $defs: { x: { $id: "https://example.com/addr", type: "string" } }, $ref: "https://example.com/addr" },
        { $id: "https://example.com/root", $defs: { x: { $id: "addr", type: "string" } }, $ref: "addr" },
        { $defs: { x: { $id: "addr", type: "string" } }, $ref: "addr" },
        { $defs: { x: { $anchor: "name", type: "string" } }, $ref: "#name" },
        { $defs: { x: { $id: "addr", $defs: { y: { type: "string" } }, $ref: "#/$defs/y" } }, $ref: "#/$defs/x" },
      ]) {
        assert.equal(valid(schema, "a"), true, JSON.stringify(schema));
        assert.equal(valid(schema, 5), false, JSON.stringify(schema));
      }
    });

    it("applies the keywords beside a `$ref`", function () {
      assert.equal(valid({ $defs: { s: { type: "string" } }, $ref: "#/$defs/s", minLength: 3 }, "a"), false);
    });

    it("checks a recursive schema, with an `$id` in it or not", function () {
      for (const extra of [{}, { $id: "https://example.com/node" }]) {
        const node = { type: "object", properties: { value: { type: "integer" } }, ...extra };
        node.properties.child = node;
        const flat = withoutCycles({ type: "object", properties: { left: node, right: node } });
        assert.equal(valid(flat, { left: { child: { value: 1 } } }), true);
        assert.equal(valid(flat, { right: { child: { value: "x" } } }), false);
      }
    });

    it("leaves a recursive schema's malformed part for the check to report", function () {
      const node = { type: "object", properties: { meta: { type: "object", properties: null } } };
      node.properties.next = node;
      assert.equal(checkSchema(withoutCycles(node), {}).invalidSchema, "`/properties/meta/properties` has a value that isn't allowed there");
    });

    it("accepts a description whose copies of a schema share an `$id`", function () {
      const address = () => ({ $id: "https://example.com/address", type: "string" });
      assert.equal(valid({ properties: { home: address(), work: address() } }, { home: "a", work: "b" }), true);
    });

    it("follows `$ref` to a place no keyword reaches", function () {
      for (const [pointer, holder] of [
        ["#/components/schemas/N", (N) => ({ components: { schemas: { N } } })],
        ["#/$defs/shop/N", (N) => ({ $defs: { shop: { N } } })],
        ["#/x-types/N", (N) => ({ "x-types": { N } })],
        ["#/dependencies/n", (N) => ({ dependencies: { n: N } })],
      ]) {
        const N = { type: "object", required: ["id"], properties: { next: { $ref: pointer } } };
        const schema = { $ref: pointer, ...holder(N) };
        assert.equal(valid(schema, { id: 1, next: { id: 2 } }), true, pointer);
        assert.equal(valid(schema, { id: 1, next: {} }), false, pointer);
      }
      assert.equal(
        checkSchema({ $ref: "#/components/schemas/N", components: { schemas: { N: { minimum: "x" } } } }, {}).invalidSchema,
        "`/components/schemas/N/minimum` has a value that isn't allowed there"
      );
    });

    it("follows a `$ref` into `if` beside an unevaluated keyword", function () {
      const schema = { unevaluatedProperties: false, if: { properties: { k: { type: "string" } } }, else: {}, properties: { k: { type: "number" }, x: { $ref: "#/if/properties/k" } } };
      assert.equal(valid(schema, { x: 5 }), false);
      assert.equal(valid(schema, { x: "s", k: 1 }), true);
      // As `withoutCycles` writes it, for a recursive schema first seen under `if`.
      const tree = { properties: { v: { type: "string" } } };
      tree.properties.kid = tree;
      const recursive = withoutCycles({ type: "object", unevaluatedProperties: false, if: { properties: { k: tree }, required: ["k"] }, properties: { k: { type: "object" }, z: tree } });
      assert.equal(valid(recursive, { z: { v: 5 } }), false);
      assert.equal(valid(recursive, { z: { v: "a" } }), true);
    });

    it("follows a `$ref` to a schema that has, or holds, an `$id` or `$anchor`", function () {
      const string = { type: "string" };
      for (const [schema, good, bad] of [
        [{ properties: { a: { $id: "addr", ...string }, b: { $ref: "#/properties/a" } }, unevaluatedProperties: false }, { b: "a" }, { b: 5 }],
        [{ x: { N: { properties: { q: { $id: "q", ...string } } } }, properties: { a: { $ref: "#/x/N" }, b: { $ref: "#/x/N/properties/q" } } }, { a: { q: "a" }, b: "a" }, { b: 5 }],
        [{ $defs: { s: { $id: "addr", properties: { a: string }, unevaluatedProperties: false } }, properties: { p: { $ref: "addr#/properties/a" } } }, { p: "a" }, { p: 5 }],
        [{ properties: { p: { $ref: "#pet" } }, components: { P: { $anchor: "pet", ...string } } }, { p: "a" }, { p: 5 }],
        [{ properties: { p: { $ref: "pet" } }, components: { P: { $id: "pet", ...string } } }, { p: "a" }, { p: 5 }],
        [{ properties: { p: { $ref: "#/components/schemas/type" } }, components: { schemas: { type: { properties: { v: { $ref: "#/components/schemas/format" } } }, format: string } } }, { p: { v: "a" } }, { p: { v: 5 } }],
        [{ $id: "https://example.com/r", x: { a: string }, properties: { p: { $ref: "https://example.com/r#/x/a" } } }, { p: "a" }, { p: 5 }],
        [{ properties: { a: string, kid: { $ref: "#" } } }, { kid: { kid: { a: "a" } } }, { kid: { kid: { a: 5 } } }],
      ]) {
        assert.equal(valid(schema, good), true, JSON.stringify(schema));
        assert.equal(valid(schema, bad), false, JSON.stringify(schema));
      }
    });

    it("follows a pointer whose slashes are percent-encoded", function () {
      assert.equal(valid({ $defs: { s: { type: "string" } }, $ref: "#/$defs%2Fs" }, 5), false);
    });

    it("prefers a schema's identifier to one an annotation repeats", function () {
      const schema = { example: { $id: "name", $anchor: "a", type: "number" }, $defs: { s: { $id: "name", type: "string" }, t: { $anchor: "a", type: "string" } }, properties: { x: { $ref: "name" }, y: { $ref: "#a" } } };
      assert.equal(valid(schema, { x: "a", y: "a" }), true);
      assert.equal(valid(schema, { x: 5 }), false);
      assert.equal(valid(schema, { y: 5 }), false);
    });

    it("ignores a lost `$ref` in a definition nothing uses", function () {
      assert.equal(valid({ $defs: { old: { $ref: "#/$defs/gone" } }, type: "object" }, {}), true);
    });

    it("says when a `$ref` leads nowhere, even one the data doesn't reach, and redacts its URL", function () {
      assert.match(checkSchema({ properties: { a: { $ref: "#/$defs/no" } } }, {}).invalidSchema, /^`\$ref` points to `#\/\$defs\/no`, which isn't in the schema$/);
      const { invalidSchema } = checkSchema({ $ref: "https://user:secret@example.com/a?token=abc" }, {});
      assert.match(invalidSchema, /^`\$ref` points to `https:\/\//);
      assert.doesNotMatch(invalidSchema, /secret|abc/);
    });
  });

  it("ignores annotations, even ones that look like identifiers", function () {
    const schema = { type: "object", example: { id: "42", $ref: "nope" }, properties: { a: { type: "string", example: { id: "42" } }, id: { type: "string" } }, "x-note": { $id: "42" } };
    assert.equal(valid(schema, { a: "x", id: "1" }), true);
  });

  describe("schemas it can't check", function () {
    it("names the value that isn't allowed", function () {
      for (const [schema, pointer] of [
        [{ minimum: "x" }, "/minimum"],
        [{ properties: { total: { minimum: "x" } } }, "/properties/total/minimum"],
        [{ type: "strin" }, "/type"],
        [{ type: "string", pattern: "(" }, "/pattern"],
        [{ patternProperties: { "(": {} } }, "/patternProperties/("],
        [{ properties: { a: { required: true } } }, "/properties/a/required"],
        [{ items: 5 }, "/items"],
        [{ items: [{ type: 5 }] }, "/items/0/type"],
        [{ enum: [] }, "/enum"],
        [{ allOf: [] }, "/allOf"],
        [{ minLength: -1 }, "/minLength"],
        [{ multipleOf: 0 }, "/multipleOf"],
        ["x", "/"],
      ]) {
        assert.equal(checkSchema(schema, {}).invalidSchema, `\`${pointer}\` has a value that isn't allowed there`, JSON.stringify(schema));
      }
    });

    it("names a keyword it can't apply", function () {
      assert.equal(checkSchema({ properties: { a: { $dynamicRef: "#x" } } }, {}).unsupported, "$dynamicRef");
      assert.equal(checkSchema({ $recursiveRef: "#" }, {}).unsupported, "$recursiveRef");
      assert.equal(checkSchema({ format: "date", formatMinimum: "2026-01-01" }, "2026-02-01").unsupported, "formatMinimum");
      assert.equal(valid({ properties: { $dynamicRef: { type: "string" } } }, { $dynamicRef: "a" }), true);
    });
  });

  it("checks a missing body against the keywords that apply to one", function () {
    for (const schema of [{}, true, { properties: { a: {} } }, { minLength: 1 }, { required: ["a"] }, { anyOf: [{ type: "object" }, {}] }, { not: { type: "string" } }])
      assert.equal(valid(schema, undefined), true, JSON.stringify(schema));
    for (const schema of [false, { type: "object" }, { enum: ["a"] }, { const: 1 }, { allOf: [{ type: "object" }] }, { not: {} }, { $defs: { o: { type: "object" } }, $ref: "#/$defs/o" }])
      assert.equal(valid(schema, undefined), false, JSON.stringify(schema));
  });

  it("says that a body is missing, and which keyword needs one", function () {
    for (const [schema, schemaPath, keyword] of [
      [{ type: "object", required: ["id"] }, "#/type", "type"],
      [{ enum: ["a"] }, "#/enum", "enum"],
      [{ const: 1 }, "#/const", "const"],
      [{ allOf: [{ type: "object" }] }, "#/allOf", "allOf"],
      [{ properties: { a: {} }, not: {} }, "#/not", "not"],
      [{ if: true, then: { type: "object" } }, "#/if", "if"],
      [{ $defs: { o: { type: "object" } }, $ref: "#/$defs/o" }, "#/$ref", "$ref"],
      [false, "#", "false"],
    ])
      assert.deepEqual(checkSchema(schema, undefined), { valid: false, errors: [{ instancePath: "", schemaPath, keyword, message: "There's no body, and the schema needs one." }] }, JSON.stringify(schema));
  });

  it("returns each problem once, with its place in the data and the schema", function () {
    assert.deepEqual(checkSchema({ required: ["id"], properties: { total: { type: "number" }, n: { exclusiveMinimum: 0 } } }, { total: "5", n: 0 }), {
      valid: false,
      errors: [
        { instancePath: "", schemaPath: "#/required", keyword: "required", message: 'Instance does not have required property "id".' },
        { instancePath: "/total", schemaPath: "#/properties/total/type", keyword: "type", message: 'Instance type "string" is invalid. Expected "number".' },
        { instancePath: "/n", schemaPath: "#/properties/n/exclusiveMinimum", keyword: "exclusiveMinimum", message: "0 is less than or equal to 0." },
      ],
    });
    assert.deepEqual(checkSchema({ dependentRequired: { card: ["cvc"] } }, { card: "4" }).errors, [
      { instancePath: "", schemaPath: "#/dependentRequired", keyword: "dependentRequired", message: 'Instance has "card" but does not have "cvc".' },
    ]);
    assert.deepEqual(checkSchema({ properties: { "a b/é": { type: "string" } }, additionalProperties: false }, { "a b/é": 1, x: 1 }).errors, [
      { instancePath: "/a b~1é", schemaPath: "#/properties/a%20b~1%C3%A9/type", keyword: "type", message: 'Instance type "number" is invalid. Expected "string".' },
      { instancePath: "", schemaPath: "#/additionalProperties", keyword: "additionalProperties", message: 'Property "x" does not match additional properties schema.' },
    ]);
    assert.deepEqual(checkSchema({ properties: { a: false } }, { a: 1 }).errors, [
      { instancePath: "/a", schemaPath: "#/properties", keyword: "false", message: "No value is allowed here." },
    ]);
    assert.equal(checkSchema({ format: "uuid" }, "x").errors[0].message, 'String does not match format "uuid".');
  });

  it("checks large data whose first `anyOf` branch doesn't match", function () {
    const data = Array.from({ length: 200000 }, (_, i) => i);
    assert.equal(valid({ anyOf: [{ items: { type: "string" } }, { items: { type: "integer" } }] }, data), true);
    assert.equal(valid({ items: { type: "string" } }, data), false);
    const object = Object.fromEntries(data.map((i) => [`k${i}`, i]));
    for (const failing of [{ additionalProperties: false }, { patternProperties: { "^k": false } }, { propertyNames: { pattern: "^z" } }]) {
      assert.equal(valid({ anyOf: [failing, {}] }, object), true, JSON.stringify(failing));
      assert.equal(valid(failing, object), false, JSON.stringify(failing));
    }
  });

  it("leaves the data and the schema as they were, unless it fills defaults", function () {
    const schema = { properties: { a: { default: 1 }, b: { $ref: "#/properties/a" } } };
    const before = JSON.stringify(schema);
    const data = {};
    checkSchema(schema, data);
    assert.deepEqual(data, {});
    checkSchema(schema, data, { useDefaults: true });
    assert.deepEqual(data, { a: 1 });
    assert.equal(JSON.stringify(schema), before);
    assert.deepEqual(Object.getOwnPropertyNames(schema.properties.b), ["$ref"]);
  });

  it("fills defaults as Ajv does", function () {
    const schemas = [
      { properties: { q: { type: "integer", default: 1 }, o: { default: {}, properties: { z: { default: 2 } } } } },
      { properties: { tags: { items: { properties: { c: { default: "red" } } } } } },
      { properties: { n: { anyOf: [{ properties: { y: { default: 9 } } }] } } },
      { allOf: [{ properties: { w: { default: 3 } } }], properties: { n: { not: { properties: { v: { default: 1 } } } } } },
      { properties: { n: {} }, additionalProperties: { properties: { x: { default: 4 } } } },
      { patternProperties: { "^t": { properties: { x: { default: 5 } } } }, additionalProperties: false },
      { if: { required: ["n"] }, then: { properties: { t: { default: 6 } } }, else: { properties: { e: { default: 7 } } } },
      { properties: { tags: { items: [{ default: 1 }, { default: 2 }, { default: 3 }] } } },
      { $defs: { d: { properties: { r: { default: 8 } } } }, $ref: "#/$defs/d" },
      { dependentSchemas: { n: { properties: { p: { default: 9 } } } } },
    ];
    for (const schema of schemas) {
      for (const data of [{}, { n: {}, tags: [{}], q: 5, t2: {} }, { tags: [], other: {} }]) {
        const [mine, theirs] = [structuredClone(data), structuredClone(data)];
        const ajv = new (schema.dependentSchemas ? Ajv2020 : Ajv)({ strictSchema: false, logger: false, useDefaults: true, allErrors: true });
        ajv.compile(schema)(theirs);
        checkSchema(schema, mine, { useDefaults: true });
        assert.deepEqual(mine, theirs, JSON.stringify({ schema, data }));
      }
    }
  });

  it("fills the defaults of the branch that the filled data takes", function () {
    const schema = { properties: { mode: { default: "a" } }, if: { required: ["mode"] }, then: { required: ["x"], properties: { x: { default: 1 } } } };
    const data = {};
    assert.equal(checkSchema(schema, data, { useDefaults: true }).valid, true);
    assert.deepEqual(data, { mode: "a", x: 1 });
    const { properties, ...branch } = schema;
    for (const apart of [{ properties, allOf: [branch] }, { properties, $defs: { base: branch }, $ref: "#/$defs/base" }]) {
      const body = {};
      assert.equal(checkSchema(apart, body, { useDefaults: true }).valid, true, JSON.stringify(apart));
      assert.deepEqual(body, { mode: "a", x: 1 });
    }
  });

  it("agrees with Ajv on generated schemas and data, apart from the known differences", function () {
    this.timeout(120000);
    let seed = 1303;
    const rnd = (n) => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) % n;
    };
    const pick = (list) => list[rnd(list.length)];
    const types = ["string", "number", "integer", "boolean", "object", "array", "null"];
    const keys = ["a", "b", "c"];
    const some = () => keys.filter(() => rnd(2));
    const data = (d) =>
      pick([
        () => pick(["", "a", "abc", "2020-01-01", "x@y.zz", "😀"]),
        () => pick([0, 1, -1, 2.5, 3000000000]),
        () => pick([true, false, null]),
        () => Object.fromEntries((d ? some() : []).map((k) => [k, data(d - 1)])),
        () => (d ? Array.from({ length: rnd(4) }, () => data(d - 1)) : []),
      ])();
    // Left out: `multipleOf`, where Ajv's floating point is wrong, and `unevaluatedItems`
    // and `prefixItems` beside `contains`, where its 2020-12 build is. So is that build
    // for `unevaluatedProperties` with `patternProperties`, which run apart.
    const makers = (d, modern) => {
      const sub = () => schema(d - 1, modern);
      const subs = () => [sub(), sub()];
      return {
        type: () => pick(types), enum: () => [data(1)], const: () => data(1),
        minimum: () => rnd(3), maximum: () => rnd(5), exclusiveMinimum: () => rnd(3), exclusiveMaximum: () => rnd(4),
        minLength: () => rnd(3), maxLength: () => rnd(4), pattern: () => pick(["^a", "\\d", "."]), format: () => pick(["date", "email", "int32", "zzz"]),
        required: some, properties: () => Object.fromEntries(some().map((k) => [k, sub()])), additionalProperties: sub,
        propertyNames: () => ({ pattern: "^[ab]" }), minProperties: () => rnd(3), maxProperties: () => rnd(4),
        minItems: () => rnd(3), maxItems: () => rnd(4), uniqueItems: () => true, contains: sub, items: sub,
        allOf: subs, anyOf: subs, oneOf: subs, not: sub, if: sub, then: sub, else: sub,
        dependencies: () => (rnd(2) ? { a: ["b"] } : { a: sub() }),
        ...(!modern && { patternProperties: () => ({ "^[ab]$": sub() }) }),
        ...(modern && { dependentRequired: () => ({ a: ["b"] }), dependentSchemas: () => ({ a: sub() }), unevaluatedProperties: () => false }),
      };
    };
    const schema = (d, modern) => {
      if (d <= 0) return pick([{}, true, false, { type: pick(types) }]);
      const make = makers(d, modern);
      const out = {};
      for (let i = 0; i < 1 + rnd(3); i++) {
        const key = pick(Object.keys(make));
        out[key] = make[key]();
      }
      return out;
    };
    const counts = { true: 0, false: 0 };
    for (const modern of [false, true]) {
      for (let i = 0; i < 1500; i++) {
        const s = schema(2, modern);
        const ajv = new (modern ? Ajv2020 : Ajv)({ strictSchema: false, logger: false, allErrors: true, allowUnionTypes: true });
        addFormats(ajv);
        const check = ajv.compile(s);
        for (const d of [data(2), data(2), data(2), undefined]) {
          let expected;
          try {
            expected = check(d);
          } catch {
            continue; // Ajv's own code crashes on some nested `unevaluatedProperties`.
          }
          counts[expected]++;
          assert.equal(valid(s, d), expected, `${JSON.stringify(s)} with ${JSON.stringify(d)}`);
        }
      }
    }
    assert.ok(counts.true > 1000 && counts.false > 1000, JSON.stringify(counts));
  });
});

describe("withVariableTypes", function () {
  const schema = { properties: { n: { type: "integer" }, f: { type: "boolean" }, s: { type: "string" }, o: { properties: { "a/b": { type: "number" } } }, l: { items: { type: "integer" } } } };

  it("gives a variable's text the number or boolean type the schema asks for", function () {
    const body = { n: "5", f: "true", s: "7", o: { "a/b": "2.5" }, l: ["1"] };
    const paths = [["n"], ["f"], ["s"], ["o", "a/b"], ["l", "0"]];
    assert.deepEqual(withVariableTypes(schema, body, paths), { n: 5, f: true, s: "7", o: { "a/b": 2.5 }, l: [1] });
    assert.equal(body.n, "5");
  });

  it("leaves text that isn't from a variable, or doesn't convert back to itself", function () {
    assert.equal(withVariableTypes(schema, { n: "5" }, []), undefined);
    assert.equal(withVariableTypes(schema, { n: "5" }, [["s"]]), undefined);
    for (const n of ["007", "1e3", "", "abc", "Infinity", "NaN", "12345678901234567890"]) assert.equal(withVariableTypes(schema, { n }, [["n"]]), undefined, n);
  });

  it("doesn't convert a value the schema doesn't ask a type of", function () {
    for (const n of [{ minLength: 4 }, { type: ["string", "integer"], minLength: 4 }, { pattern: "^[A-Z]+$" }, { format: "uuid" }, { const: 12 }])
      assert.equal(withVariableTypes({ properties: { n } }, { n: "12" }, [["n"]]), undefined, JSON.stringify(n));
    // These don't report which type was wrong.
    assert.equal(withVariableTypes({ properties: { l: { contains: { type: "integer" } } } }, { l: ["5"] }, [["l", "0"]]), undefined);
  });

  it("stays text where the schema allows both", function () {
    const both = { properties: { n: { type: "integer" }, id: { anyOf: [{ type: "integer" }, { type: "string" }] } } };
    assert.deepEqual(withVariableTypes(both, { n: "5", id: "5" }, [["n"], ["id"]]), { n: 5, id: "5" });
  });
});
