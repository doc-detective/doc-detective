// The test editor's schema-driven form model, error mapping, and step summaries
// (ADR 01270). The <dd-test-editor> element itself runs in the root e2e test.
import { expect } from "chai";
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";
import { stepActions } from "../dist/index.js";
import {
  actionField,
  commonOptions,
  fieldFor,
  variantIndex,
  validateWith,
  toEditorErrors,
  describeStep,
  rateLocator,
  stepTarget,
  ACTION_GROUPS,
  searchActions,
  insertionPoint,
} from "../dist/editor/model.js";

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

  it("draws annotations as forms, each with one type (ADR 01283)", function () {
    const annotate = actionField(schemas, "annotate");
    expect(annotate.kind).to.equal("object");
    const types = ["outline", "arrow", "badge", "callout", "blur", "text"];
    for (const key of ["add", "update"]) {
      const list = fieldFor(schemas, annotate.schema.properties[key], annotate.file);
      expect(list.kind, key).to.equal("objects");
      const item = fieldFor(schemas, list.schema.items, list.file);
      expect(item.kind, key).to.equal("object");
      expect(item.oneOf, key).to.deep.equal(types);
      expect(item.schema.properties).to.include.keys(types);
    }
    // `update` names the annotation it replaces, so `id` is required there.
    const update = fieldFor(schemas, annotate.schema.properties.update, annotate.file);
    expect(fieldFor(schemas, update.schema.items, update.file).schema.required).to.include("id");
    const shot = actionField(schemas, "screenshot").options.find((o) => o.kind === "object");
    expect(fieldFor(schemas, shot.schema.properties.annotations, shot.file).kind).to.equal("objects");
  });

  it("draws a field for every step action", function () {
    const kinds = ["string", "number", "boolean", "enum", "object", "objects", "map", "list", "variants", "json"];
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

  it("writes a sentence for each kind of schema error", function () {
    const cases = [
      [{ keyword: "maximum", instancePath: "/a", params: { limit: 9 } }, "`a` must be 9 or less."],
      [{ keyword: "exclusiveMinimum", instancePath: "/a", params: { limit: 0 } }, "`a` must be more than 0."],
      [{ keyword: "exclusiveMaximum", instancePath: "/a", params: { limit: 5 } }, "`a` must be less than 5."],
      [{ keyword: "type", instancePath: "/a", params: { type: "boolean,number,thing" } }, "`a` must be `true` or `false` or a number or thing."],
      [{ keyword: "const", instancePath: "/a", params: { allowedValue: 3 } }, "`a` must be `3`."],
      [{ keyword: "additionalProperties", instancePath: "", params: { additionalProperty: "x" } }, "The value doesn't take the key `x`."],
      [{ keyword: "minLength", instancePath: "/a", params: { limit: 1 } }, "`a` can't be empty."],
      [{ keyword: "minLength", instancePath: "/a", params: { limit: 3 } }, "`a` must be at least 3 characters long."],
      [{ keyword: "maxLength", instancePath: "/a", params: { limit: 3 } }, "`a` must be at most 3 characters long."],
      [{ keyword: "minItems", instancePath: "/keys", params: { limit: 1 } }, "`keys` needs at least one item."],
      [{ keyword: "minItems", instancePath: "/keys", params: { limit: 2 } }, "`keys` needs at least 2 items."],
      [{ keyword: "maxItems", instancePath: "/keys", params: { limit: 2 } }, "`keys` takes at most 2 items."],
      [{ keyword: "pattern", instancePath: "/keys/1", params: { pattern: "^a" } }, "`keys[1]` must match the pattern `^a`."],
      [{ keyword: "format", instancePath: "/a~1b", params: { format: "uri" } }, "`a/b` must be a valid uri."],
      [{ keyword: "oneOf", instancePath: "/a", params: { passingSchemas: [0, 1] } }, "`a` matches more than one of its allowed forms."],
      [{ keyword: "oneOf", instancePath: "/0", params: { passingSchemas: null } }, "`0` doesn't match any of its allowed forms."],
      [{ keyword: "uniqueItems", instancePath: "/a", params: {}, message: "must NOT have duplicate items" }, "`a` must NOT have duplicate items."],
      [{ keyword: "errorMessage", instancePath: "/a", params: {}, message: "must be text. Quote it!" }, "`a` must be text. Quote it!"],
    ];
    for (const [error, message] of cases) expect(toEditorErrors([error])[0].message).to.equal(message);
  });

  it("dedupes repeated errors", function () {
    const e = { keyword: "minimum", instancePath: "/a", params: { limit: 0 } };
    expect(toEditorErrors([e, { ...e }])).to.have.length(1);
  });
});

describe("editor form model edge cases", function () {
  it("names a ref it can't resolve", function () {
    expect(() => fieldFor(schemas, { $ref: "nope_v3.schema.json#" }, "step_v3")).to.throw("Couldn't resolve `nope_v3.schema.json#`.");
  });

  it("draws an untyped schema with properties as an object", function () {
    expect(fieldFor(schemas, { properties: { a: { type: "string" } } }, "step_v3").kind).to.equal("object");
    expect(fieldFor(schemas, { type: "array", properties: {} }, "step_v3").kind).to.equal("json");
  });

  it("matches lists, scalars, and unknown objects to a form", function () {
    const cls = fieldFor(schemas, { $ref: "click_v3.schema.json#/components/schemas/object/properties/elementClass" }, "step_v3");
    expect(variantIndex(cls, ["a"])).to.equal(1);
    const record = actionField(schemas, "record");
    expect(variantIndex(record, true)).to.equal(0);
    expect(variantIndex(record, { nope: 1 })).to.equal(2);
    const synthetic = { kind: "variants", options: [{ kind: "number" }, { kind: "boolean" }] };
    expect(variantIndex(synthetic, 5)).to.equal(0);
    expect(variantIndex(synthetic, false)).to.equal(1);
    expect(variantIndex(synthetic, "x")).to.equal(0);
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

  it("summarizes every locator and value shape", function () {
    const cases = [
      [{ click: { elementId: "go" } }, "Click ID `go`"],
      [{ click: { selector: "#go" } }, "Click `#go`"],
      [{ click: { elementClass: ["a", "b"] } }, "Click class `a b`"],
      [{ click: { timeout: 5 } }, "Click the element"],
      [{ click: 5 }, "Click the element"],
      [{ goTo: { url: "https://x.test" } }, "Go to https://x.test"],
      [{ checkLink: { url: "https://x.test" } }, "Check the link https://x.test"],
      [{ type: ["$TAB$", "a"] }, "Type Tab, “a”"],
      // A statement isn't the element's text (ADR 01314): the next locator names it.
      [{ click: { selector: ".reply", elementText: { semanticMatch: "Says hi." } } }, "Click `.reply`"],
      [{ description: "only" }, "Empty step"],
      [null, "Empty step"],
    ];
    for (const [step, summary] of cases) expect(describeStep(step)).to.equal(summary);
  });
});

describe("editor element theme", function () {
  const source = fs.readFileSync(path.join(here, "..", "src", "editor", "element.js"), "utf8");
  // The shared theme, the editor's rules, and <dd-action-picker>'s rules.
  const block = (name) => {
    const start = source.indexOf(`const ${name} = \``);
    return source.slice(start, source.indexOf("`;", start));
  };
  const css = ["THEME", "CSS", "PICKER_CSS"].map(block).join("\n");
  const PROPS = ["fg", "bg", "border", "control-border", "muted", "accent", "error"];

  it("takes every color from a --dd-editor-* property a host can set", function () {
    for (const p of PROPS) expect(css).to.include(`var(--dd-editor-${p},`);
    const rules = css.split("\n").filter((line) => !/^\s*--_/.test(line));
    expect(rules.join("\n")).not.to.match(/#[0-9a-f]{3,6}\b/i);
  });

  it("has dark defaults for a dark color scheme", function () {
    expect(css).to.include("@media (prefers-color-scheme: dark)");
    const dark = css.slice(css.indexOf("@media (prefers-color-scheme: dark)"));
    for (const p of PROPS) expect(dark).to.include(`var(--dd-editor-${p},`);
  });

  it("uses ADR 01283's palette and Inter where the system has it", function () {
    const dark = css.slice(css.indexOf("@media (prefers-color-scheme: dark)"));
    for (const hex of ["#161a21", "#232833", "#4f8cff", "#f06a6a"]) expect(dark).to.include(hex);
    expect(css).to.include("--dd-editor-accent, #4f8cff");
    for (const hex of ["#3fb871", "#e3a33b", "#f06a6a"]) expect(css).to.include(hex);
    expect(css).to.match(/font:[^;]*Inter, system-ui/);
  });
});

describe("rateLocator", function () {
  it("names every locator kind in words, with its rating", function () {
    const cases = [
      [{ elementTestId: "submit-login" }, { kind: "Test ID", rating: "Recommended" }],
      [{ elementId: "email" }, { kind: "ID", rating: "Good" }],
      [{ elementText: "Sign in" }, { kind: "Text", rating: "Readable" }],
      [{ elementAria: "Menu" }, { kind: "Label", rating: "Good" }],
      [{ selector: 'input[name="email"]' }, { kind: "Field name", rating: "Good" }],
      [{ selector: "textarea[name=bio]" }, { kind: "Field name", rating: "Good" }],
      [{ elementClass: "btn" }, { kind: "Class", rating: "Fragile" }],
      [{ selector: "main > div:nth-child(2) .btn" }, { kind: "CSS", rating: "Fragile" }],
      ["Sign in", { kind: "Text", rating: "Readable" }],
    ];
    for (const [locator, rated] of cases) expect(rateLocator(locator), JSON.stringify(locator)).to.deep.equal(rated);
  });

  it("rates the strongest key when a locator has several", function () {
    expect(rateLocator({ elementText: "Save", elementTestId: "save" })).to.deep.equal({ kind: "Test ID", rating: "Recommended" });
  });

  it("returns null for a value with no locator", function () {
    for (const v of [null, undefined, 5, "", {}, { timeout: 5 }]) expect(rateLocator(v)).to.equal(null);
  });

  it("rates the next locator when elementText isn't a string, such as a semanticMatch (ADR 01314)", function () {
    expect(rateLocator({ selector: ".reply", elementText: { semanticMatch: "Says hello." } })).to.deep.equal({ kind: "CSS", rating: "Fragile" });
    expect(rateLocator({ elementText: { semanticMatch: "Says hello." } })).to.equal(null);
  });
});

describe("stepTarget", function () {
  it("names how an element step finds its element", function () {
    const cases = [
      [{ click: { elementTestId: "submit-login" } }, { kind: "Test ID", value: "submit-login", rating: "Recommended" }],
      [{ click: "Sign in" }, { kind: "Text", value: "Sign in", rating: "Readable" }],
      [{ find: "Welcome" }, { kind: "Text", value: "Welcome", rating: "Readable" }],
      [{ type: { keys: "a", elementId: "email" } }, { kind: "ID", value: "email", rating: "Good" }],
      [{ click: { elementClass: ["a", "b"] } }, { kind: "Class", value: "a b", rating: "Fragile" }],
      [{ dragAndDrop: { source: { elementAria: "Card" }, target: "Done" } }, { kind: "Label", value: "Card", rating: "Good" }],
      [{ dragAndDrop: { source: "Card", target: "Done" } }, { kind: "Text", value: "Card", rating: "Readable" }],
      [{ screenshot: { crop: { selector: "#chart" } } }, { kind: "CSS", value: "#chart", rating: "Fragile" }],
      [{ find: { selector: ".reply", elementText: { semanticMatch: "Says hello." } } }, { kind: "CSS", value: ".reply", rating: "Fragile" }],
    ];
    for (const [step, target] of cases) expect(stepTarget(step), JSON.stringify(step)).to.deep.equal(target);
  });

  it("names the target of a step with no element", function () {
    const cases = [
      [{ goTo: "https://shop.example.com/" }, { value: "https://shop.example.com/" }],
      [{ goTo: { url: "https://x.test" } }, { value: "https://x.test" }],
      [{ checkLink: "https://x.test" }, { value: "https://x.test" }],
      [{ httpRequest: { url: "https://api.test" } }, { value: "https://api.test" }],
      [{ runShell: "npm test" }, { value: "npm test" }],
      [{ runShell: { command: "npm test" } }, { value: "npm test" }],
      [{ screenshot: "page.png" }, { value: "page.png" }],
      [{ screenshot: { path: "page.png" } }, { value: "page.png" }],
    ];
    for (const [step, target] of cases) expect(stepTarget(step), JSON.stringify(step)).to.deep.equal(target);
  });

  it("returns null when there's nothing to name", function () {
    for (const step of [{ wait: 500 }, { type: "abc" }, { click: {} }, { stopRecord: true }, { screenshot: true }, { description: "x" }, null]) {
      expect(stepTarget(step), JSON.stringify(step)).to.equal(null);
    }
  });
});

describe("action picker catalog", function () {
  const names = (list) => list.map((a) => `${a.name} (${a.key})`);

  it("groups the actions as ADR 01283 lists them", function () {
    expect(ACTION_GROUPS.map((g) => [g.name, g.actions.length])).to.deep.equal([
      ["Suggested", 4],
      ["Elements", 6],
      ["Page", 3],
      ["Screenshots and video", 4],
      ["Code and APIs", 6],
      ["Session and data", 6],
      ["Apps and windows", 2],
    ]);
    expect(names(ACTION_GROUPS[0].actions)).to.deep.equal(["Check it’s on the page (find)", "Screenshot it (screenshot)", "Click (click)", "Wait (wait)"]);
    expect(names(ACTION_GROUPS[2].actions)).to.deep.equal(["Go to a page (goTo)", "Check a link (checkLink)", "Wait (wait)"]);
    for (const g of ACTION_GROUPS) for (const a of g.actions) expect(a.desc).to.match(/^[A-Z].*\.$/);
  });

  it("offers every step action, and only step actions", function () {
    const keys = new Set(ACTION_GROUPS.flatMap((g) => g.actions.map((a) => a.key)));
    expect([...keys].sort()).to.deep.equal([...stepActions].sort());
  });

  it("seeds each element action with a step that's valid once its locator is picked", function () {
    const picked = ACTION_GROUPS.flatMap((g) => g.actions).filter((a) => a.pick);
    expect([...new Set(picked.map((a) => a.key))].sort()).to.deep.equal(["annotate", "click", "dragAndDrop", "find", "screenshot", "type", "upload"]);
    for (const a of picked) {
      const step = { [a.key]: structuredClone(a.pick.value) };
      const segs = a.pick.path.split("/").slice(1);
      const last = segs.pop();
      // As the editor's pick does: the locator joins an object, or replaces a string.
      const parent = segs.reduce((o, k) => o[k], step);
      parent[last] = { ...(typeof parent[last] === "object" ? parent[last] : {}), elementTestId: "x" };
      // Upload still needs the file to upload, which the person types next.
      const left = a.key === "upload" ? ["/upload/path"] : [];
      expect(validateWith(validators.step_v3, step).errors.map((e) => e.path), a.name).to.deep.equal(left);
    }
  });

  it("searches every action by name, key, and description, once each", function () {
    expect(searchActions("")).to.have.length(27);
    expect(names(searchActions("CLICK"))).to.deep.equal(["Click (click)"]);
    expect(names(searchActions("http"))).to.deep.equal(["Send an HTTP request (httpRequest)"]);
    expect(names(searchActions("a cookie"))).to.deep.equal(["Save a cookie (saveCookie)", "Load a cookie (loadCookie)"]);
    expect(searchActions("  zzz  ")).to.deep.equal([]);
  });
});

describe("insertionPoint (ADR 01284)", function () {
  it("goes before the next step during a run", function () {
    expect(insertionPoint({ next: 2, open: 4, count: 6 })).to.equal(2);
    expect(insertionPoint({ next: 0, open: null, count: 6 })).to.equal(0);
  });

  it("goes after the open step when no run is underway", function () {
    expect(insertionPoint({ next: null, open: 1, count: 6 })).to.equal(2);
    expect(insertionPoint({ next: null, open: 5, count: 6 })).to.equal(6);
  });

  it("goes at the end otherwise", function () {
    expect(insertionPoint({ next: null, open: null, count: 6 })).to.equal(6);
    expect(insertionPoint({ count: 0 })).to.equal(0);
  });
});
