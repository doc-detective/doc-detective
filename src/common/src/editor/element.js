// <dd-test-editor>: the schema-driven test editor (ADR 01270). Plain DOM code,
// bundled for browsers by scripts/buildEditor.js into dist/editor/index.js,
// which `doc-detective-common/editor` exports. Importing it defines the element.
// `dd-editor:schemas` is the v3 source schemas, inlined by the build.
import schemas from "dd-editor:schemas";
import validatorSets from "../../dist/schemas/validators.cjs";
import { stepActions } from "../stepActions.ts";
import { actionField, commonOptions, fieldFor, variantIndex, validateWith, describeStep, rateLocator, stepTarget, ACTION_GROUPS, searchActions, insertionPoint } from "./model.ts";

export { describeStep, rateLocator };

const KIND_WORDS = { "Test ID": "test ID", Text: "text", Label: "label", "Field name": "field name", Class: "class" };

const validators = validatorSets.mutating;
const SCALARS = new Set(["string", "number", "boolean", "enum"]);
const LOCATOR_KEYS = ["selector", "elementText", "elementId", "elementTestId", "elementClass", "elementAttribute", "elementAria", "elementImage"];

const THEME = `
/* Hosts theme the editor with --dd-editor-* properties; these are the defaults (ADR 01283's palette). */
:host {
  --_fg: var(--dd-editor-fg, #1d2433);
  --_bg: var(--dd-editor-bg, #fff);
  --_border: var(--dd-editor-border, #e3e6eb);
  --_control-border: var(--dd-editor-control-border, #d5d9e0);
  --_muted: var(--dd-editor-muted, #5b6475);
  --_accent: var(--dd-editor-accent, #4f8cff);
  --_error: var(--dd-editor-error, #c62828);
  /* Locator ratings, and text on the accent, the same in both schemes. */
  --_good: #3fb871;
  --_readable: #e3a33b;
  --_fragile: #f06a6a;
  --_on-accent: #0b1020;
}
@media (prefers-color-scheme: dark) {
  :host {
    --_fg: var(--dd-editor-fg, #e8eaed);
    --_bg: var(--dd-editor-bg, #161a21);
    --_border: var(--dd-editor-border, #232833);
    --_control-border: var(--dd-editor-control-border, #2f3644);
    --_muted: var(--dd-editor-muted, #9aa3b2);
    --_accent: var(--dd-editor-accent, #4f8cff);
    --_error: var(--dd-editor-error, #f06a6a);
  }
}
`;

const CSS = `${THEME}
:host { display: block; max-width: 560px; font: 14px/1.45 Inter, system-ui, sans-serif; color: var(--_fg); }
* { box-sizing: border-box; }
code { font: 12px ui-monospace, Menlo, Consolas, monospace; }
h2 { font-size: 13px; margin: 0 0 6px; }
.test { margin-bottom: 16px; }
.desc-label { display: block; font-size: 12px; color: var(--_muted); }
.steps { list-style: none; margin: 12px 0 8px; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.empty { color: var(--_muted); margin: 12px 0; }
.step { border: 1px solid var(--_border); border-radius: 10px; background: var(--_bg); }
.step.open { border-color: var(--_accent); box-shadow: 0 0 0 1px var(--_accent); }
.row { display: flex; align-items: center; gap: 12px; padding: 8px 8px 8px 12px; cursor: pointer; }
.num { width: 18px; flex: none; text-align: right; font: 500 12px/1 ui-monospace, Menlo, Consolas, monospace; color: var(--_muted); }
.main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.summary { display: block; width: 100%; min-height: 24px; text-align: left; border: 0; background: none; padding: 0; font: inherit; color: inherit; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.loc { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--_muted); min-width: 0; }
.loc span:last-child { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dot { width: 7px; height: 7px; flex: none; border-radius: 50%; background: var(--_muted); }
[data-rating=Recommended] .dot, [data-rating=Good] .dot { background: var(--_good); }
[data-rating=Readable] .dot { background: var(--_readable); }
[data-rating=Fragile] .dot { background: var(--_fragile); }
.bad { color: var(--_error); font-weight: 700; padding: 0 4px; }
.more { width: 32px; height: 32px; flex: none; border: 0; border-radius: 8px; background: none; color: var(--_muted); font-size: 18px; line-height: 1; cursor: pointer; }
.more:hover, .menu button:not(:disabled):hover, .cats button:hover, .close:hover { background: color-mix(in srgb, var(--_accent) 12%, transparent); }
.menu { inset: auto; margin: 0; padding: 4px; min-width: 160px; border: 1px solid var(--_control-border); border-radius: 10px; background: var(--_bg); color: var(--_fg); box-shadow: 0 8px 24px rgb(0 0 0 / .35); }
.menu button { display: block; width: 100%; min-height: 32px; padding: 0 10px; border: 0; border-radius: 6px; background: none; font: inherit; color: inherit; text-align: left; cursor: pointer; }
.add-step { min-height: 36px; padding: 0 12px; border: 1px dashed var(--_control-border); border-radius: 8px; background: none; font: inherit; color: var(--_muted); cursor: pointer; }
.remove, .tabs button, .add-item, .pick { min-height: 32px; border: 1px solid var(--_control-border); background: var(--_bg); border-radius: 8px; font: inherit; padding: 2px 10px; cursor: pointer; color: inherit; }
button:disabled { opacity: .4; cursor: default; }
:focus-visible { outline: 2px solid var(--_accent); outline-offset: 1px; }
.body { padding: 4px 10px 10px; border-top: 1px solid var(--_border); }
.tabs { display: flex; gap: 4px; margin: 6px 0 10px; }
.tabs [aria-selected="true"] { border-color: var(--_accent); color: var(--_accent); }
.field { margin: 0 0 10px; }
fieldset { border: 1px solid var(--_border); border-radius: 8px; padding: 6px 10px; margin: 0 0 10px; min-width: 0; }
legend { padding: 0 4px; display: flex; gap: 6px; align-items: center; }
label { display: block; margin-bottom: 2px; }
.req { color: var(--_accent); font-size: 11px; margin-left: 6px; }
input[type=text], input[type=number], input[type=search], select, textarea { width: 100%; min-height: 32px; border: 1px solid var(--_control-border); border-radius: 8px; padding: 5px 8px; font: inherit; color: inherit; background: var(--_bg); }
input[type=checkbox] { margin: 0 6px 0 0; }
.check { display: flex; align-items: center; }
textarea { font: 12px ui-monospace, Menlo, Consolas, monospace; min-height: 90px; }
[aria-invalid="true"] { border-color: var(--_error) !important; }
.help { color: var(--_muted); margin: 2px 0 0; font-size: 12px; }
.error { color: var(--_error); margin: 2px 0 0; font-size: 12px; }
.switch { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 6px; }
.switch label { display: inline; margin-left: 2px; }
.item { display: flex; gap: 4px; margin-bottom: 4px; align-items: center; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.pick { color: var(--_accent); border-color: var(--_accent); margin-left: auto; }
details { margin-top: 6px; }
summary { cursor: pointer; color: var(--_muted); margin-bottom: 6px; }
.add { width: auto; }
/* Run control (ADR 01284): drawn only when the host sets debug. */
.runbar { display: flex; gap: 6px; margin: 12px 0 0; }
.runbar button { display: inline-flex; align-items: center; gap: 6px; min-height: 32px; border: 1px solid var(--_control-border); background: var(--_bg); border-radius: 8px; font: inherit; padding: 2px 12px; cursor: pointer; color: inherit; }
.runbar button:first-child:not(:disabled) { background: var(--_accent); border-color: var(--_accent); color: var(--_on-accent); font-weight: 600; }
button.num { width: 22px; height: 22px; border: 0; border-radius: 50%; padding: 0; background: none; text-align: center; cursor: pointer; }
button.num:hover { background: color-mix(in srgb, var(--_fragile) 20%, transparent); }
button.num[aria-pressed=true] { background: var(--_fragile); color: var(--_on-accent); }
.step.next { border-color: var(--_accent); }
.next-mark { flex: none; padding: 1px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; background: color-mix(in srgb, var(--_accent) 18%, transparent); color: var(--_accent); }
.result { flex: none; font-weight: 700; }
.result[data-result=pass] { color: var(--_good); }
.result[data-result=fail] { color: var(--_fragile); }
.pending { border: 1px dashed color-mix(in srgb, var(--_fragile) 45%, var(--_border)); border-radius: 10px; background: color-mix(in srgb, var(--_fragile) 6%, transparent); }
.pending .row { cursor: default; }
.pending .what { display: flex; align-items: center; gap: 8px; }
.pending .what::before { content: ""; width: 8px; height: 8px; flex: none; border-radius: 50%; background: var(--_fragile); }
.pending .sub { font-size: 12px; color: color-mix(in srgb, var(--_fragile) 55%, var(--_muted)); }
`;

/* <dd-action-picker>'s own rules, on the same theme. */
const PICKER_CSS = `${THEME}
* { box-sizing: border-box; }
:host { font: 14px/1.45 Inter, system-ui, sans-serif; color: var(--_fg); }
code { font: 12px ui-monospace, Menlo, Consolas, monospace; }
button:disabled { opacity: .4; cursor: default; }
:focus-visible { outline: 2px solid var(--_accent); outline-offset: 1px; }
.cats button:hover, .close:hover, .actions button:not(:disabled):hover { background: color-mix(in srgb, var(--_accent) 12%, transparent); }
input[type=search] { width: 100%; border: 1px solid var(--_control-border); font: inherit; color: inherit; background: var(--_bg); }
.picker { position: fixed; inset: auto 0 0; margin: 0 auto; width: 100%; max-width: 560px; height: min(812px, calc(100vh - 48px)); max-height: none; padding: 0; border: 1px solid var(--_control-border); border-bottom: 0; border-radius: 16px 16px 0 0; background: var(--_bg); color: var(--_fg); box-shadow: 0 -12px 40px rgb(0 0 0 / .5); }
.picker[open] { display: flex; flex-direction: column; }
.picker::backdrop { background: rgb(0 0 0 / .35); }
.picker header { display: flex; flex-direction: column; gap: 12px; padding: 16px 16px 12px; border-bottom: 1px solid var(--_border); }
.picker .title { display: flex; align-items: center; gap: 10px; }
.picker h2 { margin: 0 auto 0 0; font-size: 18px; font-weight: 600; }
.close { width: 32px; height: 32px; border: 0; border-radius: 8px; background: none; color: var(--_muted); font-size: 18px; cursor: pointer; }
.picker input[type=search] { height: 40px; padding: 0 12px; border-radius: 10px; }
.pane { flex: 1; min-height: 0; display: flex; }
.cats { width: 180px; flex: none; display: flex; flex-direction: column; gap: 2px; padding: 10px 8px; border-right: 1px solid var(--_border); overflow-y: auto; }
.cats button { display: flex; align-items: center; justify-content: space-between; gap: 6px; min-height: 40px; padding: 0 10px; border: 0; border-radius: 8px; background: none; font: inherit; color: var(--_muted); text-align: left; cursor: pointer; }
.cats [aria-pressed=true] { background: color-mix(in srgb, var(--_accent) 16%, transparent); color: var(--_fg); font-weight: 600; }
.count { font-size: 12px; font-weight: 400; color: var(--_muted); }
.actions { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; padding: 10px 10px 16px; overflow-y: auto; }
.actions h3 { margin: 2px 6px 6px; font-size: 12px; font-weight: 600; color: var(--_muted); text-transform: uppercase; letter-spacing: .05em; }
.actions button { display: flex; flex-direction: column; gap: 2px; padding: 10px; border: 1px solid var(--_border); border-radius: 10px; background: none; font: inherit; color: inherit; text-align: left; cursor: pointer; }
.actions button[aria-pressed=true] { border-color: var(--_accent); background: color-mix(in srgb, var(--_accent) 10%, transparent); }
.head { display: flex; align-items: baseline; gap: 8px; width: 100%; }
.name { font-weight: 500; }
.head code { margin-left: auto; font-size: 11px; color: var(--_muted); }
.what { font-size: 12px; color: var(--_muted); }
.none { margin: 6px; color: var(--_muted); }
.note { font-size: 12px; color: color-mix(in srgb, var(--_accent) 70%, var(--_fg)); }
.picker footer { display: flex; align-items: center; gap: 10px; padding: 12px 16px; border-top: 1px solid var(--_border); }
.choice { flex: 1; min-width: 0; font-size: 13px; color: var(--_muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.go { height: 44px; padding: 0 18px; border: 0; border-radius: 10px; background: var(--_accent); color: var(--_on-accent); font: inherit; font-weight: 600; cursor: pointer; }
`;

let uid = 0;
const nextId = () => `dd${++uid}`;

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  el.append(...kids.flat(Infinity).filter((k) => k != null && k !== false));
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "value" || k === "checked") el[k] = v;
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  return el;
}

// Run toolbar icons: filled 16 px shapes, decorative beside each button's word.
const ICONS = { run: "M5 3l9 5-9 5z", step: "M3 3l8 5-8 5zM12 3h2v10h-2z", pause: "M4 3h3v10H4zM9 3h3v10H9z", stop: "M4 4h8v8H4z" };
function icon(name) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  for (const [k, v] of Object.entries({ "data-icon": name, "aria-hidden": "true", width: 14, height: 14, viewBox: "0 0 16 16", fill: "currentColor" })) svg.setAttribute(k, v);
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", ICONS[name]);
  svg.append(path);
  return svg;
}

const segs = (p) => p.split("/").slice(1).map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"));
const join = (p, k) => `${p}/${String(k).replace(/~/g, "~0").replace(/\//g, "~1")}`;
const getAt = (obj, p) => segs(p).reduce((o, k) => (o == null ? undefined : o[k]), obj);
function setAt(obj, p, v) {
  const s = segs(p);
  const last = s.pop();
  const parent = s.reduce((o, k) => (o[k] && typeof o[k] === "object" ? o[k] : (o[k] = {})), obj);
  if (v !== undefined) parent[last] = v;
  else if (Array.isArray(parent)) parent.splice(Number(last), 1);
  else delete parent[last];
}

function initialFor(f) {
  switch (f.kind) {
    case "string": return "";
    case "number": return f.schema.default ?? f.schema.minimum ?? 0;
    case "boolean": return true;
    case "enum": return f.schema.default ?? f.schema.enum[0];
    case "object": {
      // An object that takes one of several keys starts with the first, such as an outline.
      const k = f.oneOf?.[0];
      return k ? { [k]: initialFor(fieldFor(schemas, f.schema.properties[k], f.file)) } : {};
    }
    case "map": return {};
    case "list": return [""];
    case "objects": return [];
    case "variants": return initialFor(f.options[0]);
    default: return structuredClone(f.schema.examples?.[0] ?? f.schema.default ?? {});
  }
}

/** Carries a value across a switch between forms: text into the first text field, and back. */
function convert(value, f) {
  if (f.kind === "string" && value && typeof value === "object") return Object.values(value).find((v) => typeof v === "string") ?? "";
  if (f.kind === "object" && typeof value === "string" && value) {
    const key = Object.entries(f.schema.properties).find(([, raw]) => fieldFor(schemas, raw, f.file).kind === "string")?.[0];
    if (key) return { [key]: value };
  }
  return initialFor(f);
}

const isLocator = (f) =>
  (f.kind === "variants" ? f.options : [f]).some((o) => o.kind === "object" && o.schema.properties && "selector" in o.schema.properties && "elementText" in o.schema.properties);

/** A step row's second line: how the step finds its element, with a rating dot, or its target. */
function locLine(step) {
  const t = stepTarget(step);
  if (!t) return null;
  const text = t.kind ? [`By ${KIND_WORDS[t.kind] ?? t.kind} `, h("code", {}, t.value), ` · ${t.rating}`] : [t.value];
  return h("span", { class: "loc", "data-rating": t.rating }, h("span", { class: "dot", "aria-hidden": "true" }), h("span", {}, text));
}

function starter(action) {
  const example = schemas[`${action}_v3`]?.examples?.[0];
  return { [action]: example !== undefined ? structuredClone(example) : initialFor(actionField(schemas, action)) };
}

class TestEditor extends HTMLElement {
  #spec = { tests: [{ steps: [] }] };
  #open = null;
  #view = "fields";
  #live = null;
  #debug = null;
  #test = null;
  #pending = null;

  static get observedAttributes() {
    return ["pick"];
  }

  #tests = h("div");
  #picker = document.createElement("dd-action-picker");

  constructor() {
    super();
    this.attachShadow({ mode: "open" }).append(h("style", {}, CSS), this.#tests, this.#picker);
    this.#render();
  }

  attributeChangedCallback() {
    this.#render();
  }

  get spec() {
    return structuredClone(this.#spec);
  }

  set spec(value) {
    this.#spec = structuredClone(value ?? { tests: [{ steps: [] }] });
    this.#open = null;
    this.#render();
  }

  /** Run state the host draws (ADR 01284): `{ next, running, breakpoints, results }`, or null for no run UI. */
  get debug() {
    return structuredClone(this.#debug);
  }

  set debug(value) {
    this.#debug = value ? structuredClone(value) : null;
    this.#render();
  }

  /** The index of the one test the list shows, or null to show every test. */
  get test() {
    return this.#test;
  }

  set test(value) {
    this.#test = Number.isInteger(value) ? value : null;
    this.#render();
  }

  /** The summary of the step being recorded, drawn at the insertion point, or null. */
  get pending() {
    return this.#pending;
  }

  set pending(value) {
    this.#pending = value || null;
    this.#render();
  }

  /** Where a new step goes in test `test`: before the next step during a run, else after the open step, else at the end. */
  insertionIndex(test = this.#test ?? 0) {
    return insertionPoint({
      next: test === (this.#test ?? 0) ? this.#debug?.next : null,
      open: this.#open?.t === test ? this.#open.s : null,
      count: this.#spec.tests?.[test]?.steps?.length ?? 0,
    });
  }

  /**
   * Inserts a step at `at`, or at the insertion point, and returns its index.
   * `open: false` leaves it collapsed, and the open step open. `ran` passes
   * through to `stepchange`: the step already happened on the page.
   */
  addStep(step, test = 0, { open = true, at, ran = false } = {}) {
    const index = at ?? this.insertionIndex(test);
    this.#spec.tests ??= [];
    const t = (this.#spec.tests[test] ??= { steps: [] });
    t.steps ??= [];
    t.steps.splice(index, 0, structuredClone(step));
    if (this.#open?.t === test && this.#open.s >= index) this.#open.s++;
    if (open) {
      this.#open = { t: test, s: index };
      this.#view = "fields";
    }
    this.#restructured({ test, kind: "inserted", at: index, ran });
    return index;
  }

  validate() {
    return validateWith(validators.spec_v3, this.#spec);
  }

  #changed() {
    if (this.localName === "dd-step-form") {
      const step = structuredClone(this.#spec.tests[0].steps[0]);
      return this.dispatchEvent(new CustomEvent("change", { detail: { step, valid: validateWith(validators.step_v3, step).valid } }));
    }
    this.dispatchEvent(new CustomEvent("change", { detail: { spec: this.spec, valid: this.validate().valid } }));
  }

  /** Redraws after a structural change; `step` is a `stepchange` detail when the step list itself changed. */
  #restructured(step) {
    this.#render();
    this.#changed();
    if (step) this.dispatchEvent(new CustomEvent("stepchange", { detail: step }));
  }

  #request(action, index) {
    this.dispatchEvent(new CustomEvent("runrequest", { detail: index === undefined ? { action } : { action, index } }));
  }

  /** A value changed in place: refresh the open step's summary and errors without redrawing its fields. */
  #edited() {
    const { test, si, ctx, summary, badge } = this.#live;
    const step = test.steps[si];
    summary.textContent = describeStep(step);
    summary.parentElement.querySelector(".loc")?.remove();
    const loc = locLine(step);
    if (loc) summary.after(loc);
    const errors = validateWith(validators.step_v3, step).errors;
    badge.hidden = !errors.length;
    this.#showErrors(ctx, errors);
    this.#changed();
  }

  #render() {
    this.#live = null;
    if (this.localName === "dd-step-form") return this.#renderForm();
    const tests = this.#spec.tests || [];
    const one = this.#test;
    if (one !== null) return this.#tests.replaceChildren(...(tests[one] ? [this.#renderTest(tests[one], one, false)] : []));
    this.#tests.replaceChildren(...tests.map((t, ti) => this.#renderTest(t, ti, tests.length > 1)));
  }

  /** The run toolbar: Run (Continue while a run is underway), Step, Pause, and Stop. */
  #runbar() {
    const { next = null, running = false } = this.#debug;
    const button = (label, action, disabled) => h("button", { type: "button", disabled, onclick: () => this.#request(action) }, icon(action), label);
    return h(
      "div",
      { class: "runbar", role: "toolbar", "aria-label": "Run" },
      button(next !== null ? "Continue" : "Run", "run", running),
      button("Step", "step", running),
      button("Pause", "pause", !running),
      button("Stop", "stop", next === null)
    );
  }

  /** The step being recorded: a dashed row that isn't a step. */
  #pendingRow() {
    return h(
      "li",
      { class: "pending" },
      h(
        "div",
        { class: "row" },
        h("span", { class: "num", "aria-hidden": "true" }),
        h("div", { class: "main" }, h("span", { class: "what" }, this.#pending), h("span", { class: "sub" }, "Recording. It lands when you take your next action."))
      )
    );
  }

  /** <dd-step-form>: the open step's body alone, for the first step of the first test. */
  #renderForm() {
    const test = this.#spec.tests[0];
    const step = test.steps[0];
    if (!step) return this.#tests.replaceChildren();
    const ctx = { step, ti: 0, si: 0, fields: new Map(), stepErrors: h("div", { class: "error", role: "alert" }) };
    this.#tests.replaceChildren(this.#renderBody(test, ctx));
    // #edited refreshes a row's summary and badge; the form has none to show.
    const summary = h("span");
    h("div", {}, summary);
    this.#live = { test, si: 0, ctx, summary, badge: h("span") };
    this.#showErrors(ctx, validateWith(validators.step_v3, step).errors);
  }

  #renderTest(test, ti, many) {
    const id = nextId();
    const steps = test.steps || [];
    // Run state and the pending row belong to the shown test (test 0 when every test shows).
    const shown = ti === (this.#test ?? 0);
    const debug = shown && this.#debug ? this.#debug : null;
    const rows = steps.map((step, si) => this.#renderStep(test, ti, step, si, debug));
    if (shown && this.#pending) rows.splice(this.insertionIndex(ti), 0, this.#pendingRow());
    return h(
      "section",
      { class: "test" },
      many && h("h2", {}, `Test ${ti + 1}`),
      h("label", { for: id, class: "desc-label" }, "Description"),
      h("input", {
        id,
        type: "text",
        placeholder: "What this test checks",
        "data-path": `/tests/${ti}/description`,
        value: test.description ?? "",
        oninput: (e) => {
          if (e.target.value) test.description = e.target.value;
          else delete test.description;
          this.#changed();
        },
      }),
      debug && this.#runbar(),
      rows.length
        ? h("ol", { class: "steps" }, rows)
        : h("p",{ class: "empty" }, this.hasAttribute("pick") ? "No steps yet. Click and type in Chrome, or add a step." : "No steps yet."),
      h("button", { type: "button", class: "add-step", onclick: () => this.#openPicker(ti) }, "+ Add a step")
    );
  }

  #renderStep(test, ti, step, si, debug) {
    const n = si + 1;
    const last = test.steps.length - 1;
    const open = this.#open?.t === ti && this.#open?.s === si;
    const errors = validateWith(validators.step_v3, step).errors;
    // The row's summary button carries keyboard focus; a click anywhere on the row opens the step.
    const summary = h("button", { type: "button", class: "summary", "aria-expanded": String(open) }, describeStep(step));
    const badge = h("span", { class: "bad", title: "This step has errors.", hidden: !errors.length }, "!");
    const menuId = nextId();
    const more = h(
      "button",
      { type: "button", class: "more", "aria-label": `Step ${n} options`, "aria-haspopup": "menu", popovertarget: menuId, onclick: (e) => { e.stopPropagation(); more.focus(); } },
      "⋯"
    );
    const item = (label, run, disabled = false) =>
      h("button", { type: "button", role: "menuitem", disabled, onclick: () => { menu.hidePopover(); run(); } }, label);
    const menu = h(
      "div",
      {
        id: menuId,
        class: "menu",
        popover: "auto",
        role: "menu",
        "aria-label": `Step ${n} options`,
        onbeforetoggle: (e) => {
          if (e.newState !== "open") return;
          const r = more.getBoundingClientRect();
          menu.style.top = `${r.bottom + 4}px`;
          menu.style.right = `${document.documentElement.clientWidth - r.right}px`;
        },
        ontoggle: (e) => {
          if (e.newState === "open") menu.querySelector("button:not(:disabled)").focus();
          // Closing with focus inside (Escape, or a click on no other control) returns it to ⋯.
          else if (menu.contains(this.shadowRoot.activeElement)) more.focus();
        },
        onkeydown: (e) => {
          const items = [...menu.querySelectorAll("button:not(:disabled)")];
          const to = { ArrowDown: items.indexOf(this.shadowRoot.activeElement) + 1, ArrowUp: items.indexOf(this.shadowRoot.activeElement) - 1, Home: 0, End: -1 }[e.key];
          if (to === undefined) return;
          e.preventDefault();
          items.at(to % items.length).focus();
        },
      },
      debug && item("Run to here", () => this.#request("runTo", si)),
      debug && item("Run from here", () => this.#request("runFrom", si)),
      item("Move up", () => this.#move(test, ti, si, -1), si === 0),
      item("Move down", () => this.#move(test, ti, si, 1), si === last),
      item("Duplicate", () => this.#duplicate(test, ti, si)),
      item("Delete", () => this.#remove(test, ti, si))
    );
    const isNext = debug?.next === si;
    const result = debug?.results?.[si];
    const num = debug
      ? h(
          "button",
          {
            type: "button",
            class: "num",
            "aria-label": `Breakpoint on step ${n}`,
            "aria-pressed": String(!!debug.breakpoints?.includes(si)),
            onclick: (e) => {
              e.stopPropagation();
              this.#request("breakpoint", si);
            },
          },
          String(n)
        )
      : h("span", { class: "num", "aria-hidden": "true" }, String(n));
    const li = h(
      "li",
      { class: ["step", open && "open", isNext && "next"].filter(Boolean).join(" ") },
      h(
        "div",
        {
          class: "row",
          onclick: () => {
            this.#open = open ? null : { t: ti, s: si };
            this.#view = "fields";
            this.#render();
          },
        },
        num,
        h("div", { class: "main" }, summary, locLine(step)),
        isNext && h("span", { class: "next-mark" }, "Next"),
        result && h("span", { class: "result", role: "img", "data-result": result, "aria-label": result === "pass" ? "Passed" : "Failed" }, result === "pass" ? "✓" : "✕"),
        badge,
        more
      ),
      menu
    );
    if (open) {
      const ctx = { step, ti, si, fields: new Map(), stepErrors: h("div", { class: "error", role: "alert" }) };
      li.append(this.#renderBody(test, ctx));
      this.#live = { test, si, ctx, summary, badge };
      this.#showErrors(ctx, errors);
    }
    return li;
  }

  #move(test, ti, si, by) {
    const to = si + by;
    [test.steps[si], test.steps[to]] = [test.steps[to], test.steps[si]];
    if (this.#open?.t === ti) this.#open.s = this.#open.s === si ? to : this.#open.s === to ? si : this.#open.s;
    this.#restructured({ test: ti, kind: "moved", from: si, to });
  }

  #duplicate(test, ti, si) {
    test.steps.splice(si + 1, 0, structuredClone(test.steps[si]));
    if (this.#open?.t === ti && this.#open.s > si) this.#open.s++;
    this.#restructured({ test: ti, kind: "inserted", at: si + 1, ran: false });
  }

  /** + Add a step: the action picker (ADR 01283), adding the choice to test `ti`. */
  #openPicker(ti) {
    const pickable = (a) => !!a?.pick && this.hasAttribute("pick");
    this.#picker.open({
      title: "Add a step",
      groups: ACTION_GROUPS,
      search: searchActions,
      placeholder: `Search ${searchActions("").length} actions, like click, screenshot, or http`,
      note: (a) => (pickable(a) ? "You pick the element next" : null),
      describe: (a) => (pickable(a) ? `${a.name}: pick the element on the page next.` : `${a.name}: you set its options in the new step.`),
      go: (a) => (pickable(a) ? "Pick element" : "Add step"),
      onGo: (a) => {
        if (!pickable(a)) return this.addStep(starter(a.key), ti);
        const si = this.addStep({ [a.key]: structuredClone(a.pick.value) }, ti);
        this.#pick({ step: this.#spec.tests[ti].steps[si], ti, si }, a.pick.path);
      },
    });
  }

  #remove(test, ti, si) {
    test.steps.splice(si, 1);
    if (this.#open?.t === ti) {
      if (this.#open.s === si) this.#open = null;
      else if (this.#open.s > si) this.#open.s--;
    }
    this.#restructured({ test: ti, kind: "removed", at: si });
  }

  #renderBody(test, ctx) {
    const tab = (view, label) =>
      h("button", { type: "button", role: "tab", "aria-selected": String(this.#view === view), onclick: () => { this.#view = view; this.#render(); } }, label);
    const body = h("div", { class: "body" }, h("div", { class: "tabs", role: "tablist" }, tab("fields", "Fields"), tab("json", "JSON")));
    if (this.#view === "json") {
      const id = nextId();
      const err = h("p", { class: "error", id: nextId(), hidden: true });
      body.append(
        h("label", { for: id }, "Step as JSON"),
        h("textarea", {
          id,
          spellcheck: "false",
          "aria-describedby": err.id,
          value: JSON.stringify(ctx.step, null, 2),
          oninput: (e) => {
            let parsed;
            try {
              parsed = JSON.parse(e.target.value);
            } catch {
              parsed = undefined;
            }
            const ok = parsed && typeof parsed === "object" && !Array.isArray(parsed);
            err.hidden = ok;
            err.textContent = ok ? "" : "Couldn't read this as a JSON object. The step keeps its last valid value.";
            e.target.setAttribute("aria-invalid", String(!ok));
            if (!ok) return;
            test.steps[ctx.si] = ctx.step = parsed;
            this.#edited();
          },
        }),
        err,
        ctx.stepErrors
      );
      return body;
    }
    const action = Object.keys(ctx.step).find((k) => stepActions.includes(k));
    if (action) body.append(this.#field(ctx, actionField(schemas, action), `/${action}`, { name: action, required: true, depth: 0 }));
    const present = [];
    const absent = [];
    for (const [name, f] of commonOptions(schemas)) {
      if (name === "description" || name === "stepId") body.append(this.#field(ctx, f, `/${name}`, { name, depth: 1 }));
      else if (name in ctx.step) present.push(this.#field(ctx, f, `/${name}`, { name, depth: 1, removable: true }));
      else absent.push([name, f]);
    }
    body.append(
      h("details", { open: present.length > 0 }, h("summary", {}, "More options"), present, this.#addSelect("+ Add an option…", "Add an option", absent, "", ctx)),
      ctx.stepErrors
    );
    return body;
  }

  #addSelect(placeholder, label, items, path, ctx) {
    if (!items.length) return null;
    return h(
      "select",
      {
        class: "add",
        "aria-label": label,
        onchange: (e) => {
          const [k, f] = items.find(([k]) => k === e.target.value) || [];
          if (!k) return;
          setAt(ctx.step, join(path, k), initialFor(f));
          this.#restructured();
        },
      },
      h("option", { value: "" }, placeholder),
      items.map(([k]) => h("option", { value: k }, k))
    );
  }

  /** Draws one value. `depth` 0 is the action's own object, whose scalar fields always show. */
  #field(ctx, field, path, { name, required = false, depth, removable = false }) {
    const value = getAt(ctx.step, path);
    const desc = field.schema.description;
    const helpId = desc ? nextId() : null;
    const help = desc ? h("p", { class: "help", id: helpId }, desc) : null;
    const err = h("p", { class: "error", id: nextId(), hidden: true });
    const title = [h("code", {}, name), required ? h("span", { class: "req" }, "required") : null];
    const remove = removable
      ? h("button", { type: "button", class: "remove", "aria-label": `Remove ${name}`, onclick: () => { setAt(ctx.step, path, undefined); this.#restructured(); } }, "✕")
      : null;
    const register = (control) => {
      ctx.fields.set(path, { control, err, helpId });
      if (helpId) control.setAttribute("aria-describedby", helpId);
      return control;
    };
    const set = (v) => {
      setAt(ctx.step, path, v);
      this.#edited();
    };

    if (SCALARS.has(field.kind)) {
      const id = nextId();
      const s = field.schema;
      let control;
      if (field.kind === "string") {
        control = h("input", { id, type: "text", value: value ?? "", oninput: (e) => set(e.target.value === "" && !required ? undefined : e.target.value) });
      } else if (field.kind === "number") {
        control = h("input", {
          id,
          type: "number",
          step: s.type === "integer" ? "1" : "any",
          placeholder: s.default,
          value: value ?? "",
          oninput: (e) => set(e.target.value === "" ? undefined : Number(e.target.value)),
        });
      } else if (field.kind === "boolean") {
        control = h("input", {
          id,
          type: "checkbox",
          checked: value ?? s.default === true,
          onchange: (e) => set(e.target.checked ? true : s.default === true ? false : undefined),
        });
      } else {
        const blank = required ? null : h("option", { value: "" }, s.default !== undefined ? `Default (${s.default})` : "Not set");
        control = h(
          "select",
          { id, onchange: (e) => set(e.target.value === "" ? undefined : s.enum.find((v) => String(v) === e.target.value)) },
          blank,
          s.enum.map((v) => h("option", { value: String(v), selected: value !== undefined && String(v) === String(value) }, String(v)))
        );
      }
      control.setAttribute("data-path", path);
      register(control);
      const label = h("label", { for: id }, title);
      return field.kind === "boolean"
        ? h("div", { class: "field" }, h("div", { class: "check" }, control, label, remove), help, err)
        : h("div", { class: "field" }, label, h("div", { class: "item" }, control, remove), help, err);
    }

    const pick =
      this.hasAttribute("pick") && isLocator(field)
        ? h("button", { type: "button", class: "pick", "data-for": path, onclick: () => this.#pick(ctx, path) }, "Pick on the page")
        : null;
    // A variants box's chosen form carries the path, so `[data-path]` finds one control.
    const box = h("fieldset", { "data-path": field.kind === "variants" ? null : path }, h("legend", {}, title, pick, remove), help);
    register(box);

    if (field.kind === "variants") {
      const idx = variantIndex(field, value);
      const radios = field.options.map((o, i) => {
        const id = nextId();
        return h(
          "span",
          {},
          h("input", { id, type: "radio", name: path, checked: i === idx, onchange: () => { setAt(ctx.step, path, convert(value, o)); this.#restructured(); } }),
          h("label", { for: id }, o.label)
        );
      });
      box.append(h("div", { class: "switch", role: "radiogroup", "aria-label": `Form of ${name}` }, radios));
      const opt = field.options[idx];
      if (opt.kind === "object") box.append(...this.#properties(ctx, opt, path, depth));
      else box.append(this.#field(ctx, opt, path, { name, required, depth }));
    } else if (field.kind === "object") {
      box.append(...this.#properties(ctx, field, path, depth));
    } else if (field.kind === "objects") {
      // One box per item, each with ✕, then + Add an item.
      // The list's own help says what an item is, so the items skip theirs.
      const found = fieldFor(schemas, field.schema.items, field.file);
      const item = { ...found, schema: { ...found.schema, description: undefined } };
      const items = Array.isArray(value) ? value : [];
      items.forEach((_, i) => box.append(this.#field(ctx, item, join(path, i), { name: `${name} ${i + 1}`, depth: depth + 1, removable: true })));
      box.append(h("button", { type: "button", class: "add-item", onclick: () => { setAt(ctx.step, path, [...items, initialFor(item)]); this.#restructured(); } }, "+ Add an item"));
    } else if (field.kind === "list") {
      const items = Array.isArray(value) ? value : [];
      items.forEach((item, i) => {
        const id = nextId();
        box.append(
          h("label", { for: id, class: "sr" }, `${name} item ${i + 1}`),
          h(
            "div",
            { class: "item" },
            h("input", { id, type: "text", "data-path": join(path, i), value: item ?? "", oninput: (e) => { items[i] = e.target.value; set(items); } }),
            h("button", { type: "button", class: "remove", "aria-label": `Remove ${name} item ${i + 1}`, onclick: () => { items.splice(i, 1); setAt(ctx.step, path, items); this.#restructured(); } }, "✕")
          )
        );
      });
      box.append(h("button", { type: "button", class: "add-item", onclick: () => { setAt(ctx.step, path, [...items, ""]); this.#restructured(); } }, "+ Add an item"));
    } else if (field.kind === "map") {
      const obj = value && typeof value === "object" ? value : {};
      const types = [].concat(field.schema.additionalProperties.type || "string");
      const parse = (t) =>
        types.includes("boolean") && /^(true|false)$/.test(t) ? t === "true" : types.includes("number") && t.trim() !== "" && !isNaN(Number(t)) ? Number(t) : t;
      Object.entries(obj).forEach(([k, v], i) => {
        const keyId = nextId();
        const valId = nextId();
        box.append(
          h(
            "div",
            { class: "item" },
            h("label", { for: keyId, class: "sr" }, `${name} key ${i + 1}`),
            h("input", {
              id: keyId,
              type: "text",
              value: k,
              onchange: (e) => {
                const renamed = Object.fromEntries(Object.entries(obj).map(([ok, ov]) => [ok === k ? e.target.value : ok, ov]));
                setAt(ctx.step, path, renamed);
                this.#restructured();
              },
            }),
            h("label", { for: valId, class: "sr" }, `${name} value ${i + 1}`),
            h("input", { id: valId, type: "text", "data-path": join(path, k), value: typeof v === "string" ? v : JSON.stringify(v), oninput: (e) => { obj[k] = parse(e.target.value); set(obj); } }),
            h("button", { type: "button", class: "remove", "aria-label": `Remove ${name} key ${i + 1}`, onclick: () => { delete obj[k]; setAt(ctx.step, path, obj); this.#restructured(); } }, "✕")
          )
        );
      });
      box.append(
        h("button", {
          type: "button",
          class: "add-item",
          onclick: () => {
            let k = "key";
            for (let i = 2; k in obj; i++) k = `key${i}`;
            setAt(ctx.step, path, { ...obj, [k]: "" });
            this.#restructured();
          },
        }, "+ Add a key")
      );
    } else {
      const id = nextId();
      const area = h("textarea", {
        id,
        spellcheck: "false",
        "data-path": path,
        value: value === undefined ? "" : JSON.stringify(value, null, 2),
        oninput: (e) => {
          if (e.target.value.trim() === "") return set(undefined);
          try {
            set(JSON.parse(e.target.value));
          } catch {
            err.hidden = false;
            err.textContent = "Couldn't read this as JSON. The field keeps its last valid value.";
            area.setAttribute("aria-invalid", "true");
            area.setAttribute("aria-describedby", [helpId, err.id].filter(Boolean).join(" "));
          }
        },
      });
      box.append(h("label", { for: id, class: "sr" }, `${name} as JSON`), area);
      register(area);
    }
    box.append(err);
    return box;
  }

  #properties(ctx, field, path, depth) {
    const obj = getAt(ctx.step, path) || {};
    const required = field.schema.required || [];
    const shown = [];
    const hidden = [];
    // An object that takes exactly one of several keys: a Type switch, then that key's field first.
    const types = field.oneOf || [];
    const type = types.find((k) => k in obj) ?? types[0];
    if (types.length) {
      const radios = types.map((k) => {
        const id = nextId();
        const change = () => {
          const value = obj[type] ?? initialFor(fieldFor(schemas, field.schema.properties[k], field.file));
          const next = { [k]: value, ...Object.fromEntries(Object.entries(obj).filter(([o]) => !types.includes(o))) };
          setAt(ctx.step, path, next);
          this.#restructured();
        };
        return h("span", {}, h("input", { id, type: "radio", name: `${path}#type`, checked: k === type, onchange: change }), h("label", { for: id }, k));
      });
      shown.push(h("div", { class: "switch", role: "radiogroup", "aria-label": "Type" }, h("span", { class: "help", "aria-hidden": "true" }, "Type"), radios));
    }
    const props = Object.entries(field.schema.properties || {}).filter(([k]) => !types.includes(k) || k === type);
    if (type) props.sort(([a], [b]) => (b === type) - (a === type));
    for (const [k, raw] of props) {
      const f = fieldFor(schemas, raw, field.file);
      if (f.schema.readOnly) continue;
      const present = k in obj;
      const isRequired = required.includes(k) || k === type;
      const always = depth === 0 && SCALARS.has(f.kind);
      if (present || isRequired || always) shown.push(this.#field(ctx, f, join(path, k), { name: k, required: isRequired, depth: depth + 1, removable: present && !isRequired && !always }));
      else hidden.push([k, f]);
    }
    const add = this.#addSelect("+ Add a field…", "Add a field", hidden, path, ctx);
    return add ? [...shown, add] : shown;
  }

  #pick(ctx, path) {
    const { step, ti, si } = ctx;
    const resolve = (locator) => {
      const current = getAt(step, path);
      let next = structuredClone(locator);
      if (current && typeof current === "object" && next && typeof next === "object") {
        next = { ...Object.fromEntries(Object.entries(current).filter(([k]) => !LOCATOR_KEYS.includes(k))), ...next };
      }
      setAt(step, path, next);
      this.#restructured();
    };
    this.dispatchEvent(new CustomEvent("pickrequest", { detail: { path: `/tests/${ti}/steps/${si}${path}`, resolve } }));
  }

  #showErrors(ctx, errors) {
    for (const { control, err, helpId } of ctx.fields.values()) {
      control.removeAttribute("aria-invalid");
      if (helpId) control.setAttribute("aria-describedby", helpId);
      else control.removeAttribute("aria-describedby");
      err.hidden = true;
      err.textContent = "";
    }
    ctx.stepErrors.replaceChildren();
    for (const e of errors) {
      let p = e.path;
      while (p && !ctx.fields.has(p)) p = p.slice(0, p.lastIndexOf("/"));
      const target = ctx.fields.get(p);
      if (!target) {
        ctx.stepErrors.append(h("p", {}, e.message));
        continue;
      }
      target.control.setAttribute("aria-invalid", "true");
      target.control.setAttribute("aria-describedby", [target.helpId, target.err.id].filter(Boolean).join(" "));
      target.err.hidden = false;
      target.err.append(h("span", {}, e.message, " "));
    }
  }
}

/**
 * <dd-action-picker>: categories of actions, search, and one button for the
 * choice (ADR 01283). `<dd-test-editor>` opens it for + Add a step, and the
 * Recorder's element panel for More actions.
 */
class ActionPicker extends HTMLElement {
  #dialog = h("dialog", { class: "picker", "aria-labelledby": "dd-picker-title" });

  constructor() {
    super();
    this.attachShadow({ mode: "open" }).append(h("style", {}, PICKER_CSS), this.#dialog);
  }

  get isOpen() {
    return this.#dialog.open;
  }

  close() {
    this.#dialog.close();
  }

  /**
   * Opens the picker. `groups` are `{ name, actions }`, each action
   * `{ id?, name, key, desc, disabled? }`; a disabled action shows `desc` as its reason.
   * `search(q)` lists the matches, by default every action whose name, key, or
   * description holds `q`. `note(a)`, `describe(a)`, and `go(a)` word an action's
   * note, the footer's line, and its button. `onGo(a)` runs after the picker closes.
   */
  open({ title, groups, search, placeholder = "Search actions", note = () => null, describe = (a) => `${a.name}.`, go = () => "Choose", onGo }) {
    const dialog = this.#dialog;
    search ??= (q) => {
      const words = q.trim().toLowerCase();
      return [...new Set(groups.flatMap((g) => g.actions))].filter((a) => `${a.name} ${a.key} ${a.desc}`.toLowerCase().includes(words));
    };
    let cat = groups[0];
    let q = "";
    let choice = null;
    const input = h("input", {
      type: "search",
      "aria-label": "Search actions",
      placeholder,
      autofocus: true,
      oninput: (e) => {
        q = e.target.value.trim();
        drawList();
      },
    });
    const catButtons = groups.map((g) =>
      h(
        "button",
        {
          type: "button",
          onclick: () => {
            cat = g;
            q = input.value = "";
            drawList();
          },
        },
        h("span", { class: "cat" }, g.name),
        h("span", { class: "count" }, String(g.actions.length))
      )
    );
    const actions = h("div", { class: "actions" });
    const choiceText = h("span", { class: "choice", "aria-live": "polite" });
    const button = h("button", {
      type: "button",
      class: "go",
      onclick: () => {
        dialog.close();
        onGo(choice);
      },
    });
    const drawFooter = () => {
      choiceText.textContent = choice ? describe(choice) : "Choose an action.";
      button.textContent = choice ? go(choice) : go(null) ?? "Choose";
      button.disabled = !choice;
    };
    const drawList = () => {
      catButtons.forEach((b, i) => b.setAttribute("aria-pressed", String(!q && groups[i] === cat)));
      const list = q ? search(q) : cat.actions;
      actions.replaceChildren(
        h("h3", {}, q ? `Results for “${q}”` : cat.name),
        ...(list.length ? [] : [h("p", { class: "none" }, "No action matches. Try another word, like click, check, or wait.")]),
        ...list.map((a) => {
          const n = note(a);
          return h(
            "button",
            {
              type: "button",
              "data-id": a.id ?? a.key,
              disabled: !!a.disabled,
              "aria-pressed": String(a === choice),
              onclick: (e) => {
                choice = a;
                for (const b of actions.querySelectorAll("button")) b.setAttribute("aria-pressed", String(b === e.currentTarget));
                drawFooter();
              },
            },
            h("span", { class: "head" }, h("span", { class: "name" }, a.name), h("code", {}, a.key)),
            h("span", { class: "what" }, a.desc),
            n && h("span", { class: "note" }, n)
          );
        })
      );
    };
    dialog.replaceChildren(
      h(
        "header",
        {},
        h("div", { class: "title" }, h("h2", { id: "dd-picker-title" }, title), h("button", { type: "button", class: "close", "aria-label": "Close", onclick: () => dialog.close() }, "✕")),
        input
      ),
      h("div", { class: "pane" }, h("nav", { class: "cats", "aria-label": "Categories" }, catButtons), actions),
      h("footer", {}, choiceText, button)
    );
    drawList();
    drawFooter();
    dialog.showModal();
  }
}

/**
 * <dd-step-form>: one step's fields, as an open step shows them in
 * <dd-test-editor> (ADR 01283). Set and read `step`; `change` carries
 * `{ step, valid }`, and `pickrequest` works as in the editor.
 */
class StepForm extends TestEditor {
  get step() {
    return this.spec.tests[0].steps[0];
  }

  set step(value) {
    this.spec = { tests: [{ steps: value ? [value] : [] }] };
  }
}

if (!customElements.get("dd-step-form")) customElements.define("dd-step-form", StepForm);
if (!customElements.get("dd-action-picker")) customElements.define("dd-action-picker", ActionPicker);
if (!customElements.get("dd-test-editor")) customElements.define("dd-test-editor", TestEditor);
