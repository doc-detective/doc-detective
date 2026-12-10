// The test editor's schema-driven form model, error mapping, and step summaries
// (ADR 01270). The <dd-test-editor> element itself runs in the root e2e test.
import { expect } from "chai";
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";
import { stepActions } from "../dist/index.js";
import { actionField, commonOptions, fieldFor, variantIndex, validateWith, describeStep } from "../dist/editor/model.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const validators = require("../dist/schemas/validators.cjs").mutating;
const srcDir = path.join(here, "..", "src", "schemas", "src_schemas");
const schemas = Object.fromEntries(
  fs
    .readdirSync(srcDir)
    .filter((f) => f.endsWith("_v3.schema.json"))
    .map((f) => [f.replace(".schema.json", ""), JSON.parse(fs.readFileSync(path.join(srcDir, f), "utf8"))])
);

describe("editor form model", function () {
  it("builds dragAndDrop's fields from its schema", function () {
    const f = actionField(schemas, "dragAndDrop");
    expect(f.kind).to.equal("object");
    expect(f.schema.required).to.deep.equal(["source", "target"]);
    const source = fieldFor(schemas, f.schema.properties.source, f.file);
    expect(source.kind).to.equal("variants");
    expect(source.schema.description).to.equal("The element to drag.");
    expect(source.options.map((o) => o.label)).to.deep.equal(["Element (simple)", "Element (detailed)"]);
    expect(source.options.map((o) => o.kind)).to.deep.equal(["string", "object"]);
    const duration = fieldFor(schemas, f.schema.properties.duration, f.file);
    expect(duration).to.include({ kind: "number" });
    expect(duration.schema.default).to.equal(1000);
    const surface = fieldFor(schemas, f.schema.properties.surface, f.file);
    expect(surface.options.map((o) => [o.label, o.kind])).to.deep.equal([
      ["Surface (by browser engine)", "enum"],
      ["Browser surface", "object"],
    ]);
  });

  it("unwraps allOf guards and follows refs across files", function () {
    const click = actionField(schemas, "click");
    expect(click.kind).to.equal("variants");
    expect(click.options.map((o) => o.label)).to.deep.equal(["Click element (simple)", "Click element (detailed)"]);
    const obj = click.options[1];
    expect(fieldFor(schemas, obj.schema.properties.elementAttribute, obj.file).kind).to.equal("map");
    expect(fieldFor(schemas, obj.schema.properties.button, obj.file).kind).to.equal("enum");
    const cls = fieldFor(schemas, obj.schema.properties.elementClass, obj.file);
    expect(cls.options.map((o) => o.kind)).to.deep.equal(["string", "list"]);
    expect(fieldFor(schemas, obj.schema.properties.elementImage, obj.file).kind).to.not.equal("json");
  });

  it("draws a field for every step action", function () {
    const kinds = ["string", "number", "boolean", "enum", "object", "map", "list", "variants", "json"];
    for (const action of stepActions) expect(kinds).to.include(actionField(schemas, action).kind, action);
  });

  it("picks the variant a value matches", function () {
    const source = fieldFor(schemas, actionField(schemas, "dragAndDrop").schema.properties.source, "dragAndDrop_v3");
    expect(variantIndex(source, "Save")).to.equal(0);
    expect(variantIndex(source, { elementText: "Save" })).to.equal(1);
  });

  it("lists the shared step options, without result-only keys", function () {
    const names = commonOptions(schemas).map(([name]) => name);
    expect(names.slice(0, 2)).to.deep.equal(["description", "stepId"]);
    expect(names).to.include("variables");
    expect(names).to.not.include.members(["$schema", "durationMs", "result", "startedAt"]);
  });
});

describe("editor validation messages", function () {
  const check = (step) => validateWith(validators.step_v3, step);

  it("reports one sentence on the field, without mutating the step", function () {
    const step = { dragAndDrop: { source: "a", target: "b", duration: -5 } };
    expect(check(step)).to.deep.equal({
      valid: false,
      errors: [{ path: "/dragAndDrop/duration", message: "`duration` must be 0 or more." }],
    });
    expect(step).to.deep.equal({ dragAndDrop: { source: "a", target: "b", duration: -5 } });
  });

  it("puts a missing required key on that key's field", function () {
    expect(check({ dragAndDrop: { source: "a" } }).errors).to.deep.equal([
      { path: "/dragAndDrop/target", message: "`target` is required." },
    ]);
  });

  it("trims anyOf branch noise", function () {
    expect(check({ click: { button: "x", elementText: "a" } }).errors).to.deep.equal([
      { path: "/click/button", message: "`button` must be one of `left`, `right`, `middle`." },
    ]);
    const errors = check({ dragAndDrop: { source: {}, target: "b" } }).errors;
    expect(errors).to.have.length(1);
    expect(errors[0].path).to.equal("/dragAndDrop/source");
    expect(errors[0].message).to.match(/^`source` .*\.$/);
  });

  it("passes a valid step", function () {
    expect(check({ click: "Save" })).to.deep.equal({ valid: true, errors: [] });
  });
});

describe("describeStep", function () {
  it("summarizes steps in plain language", function () {
    const cases = [
      [{ goTo: "https://example.com" }, "Go to https://example.com"],
      [{ click: { elementText: "Save" } }, "Click “Save”"],
      [{ click: { elementTestId: "save" } }, "Click test ID `save`"],
      [{ type: { keys: ["hello", "$ENTER$"], selector: "#q" } }, "Type “hello”, then Enter, into `#q`"],
      [{ type: { keys: "$PASSWORD", elementId: "pw" } }, "Type the `PASSWORD` variable into ID `pw`"],
      [{ find: { elementAria: "Menu", click: true } }, "Find label “Menu” and click it"],
      [{ find: "Welcome" }, "Find “Welcome”"],
      [{ screenshot: { path: "a.png" } }, "Take a screenshot"],
      [{ checkLink: "https://x.test" }, "Check the link https://x.test"],
      [{ wait: 500 }, "wait step"],
    ];
    for (const [step, summary] of cases) expect(describeStep(step)).to.equal(summary);
  });
});
