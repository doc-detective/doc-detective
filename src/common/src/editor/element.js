// <dd-test-editor>: the schema-driven test editor (ADR 01270). Plain DOM code,
// bundled for browsers by scripts/buildEditor.js into dist/editor/index.js,
// which `doc-detective-common/editor` exports. Importing it defines the element.
// `dd-editor:schemas` is the v3 source schemas, inlined by the build.
import schemas from "dd-editor:schemas";
import validatorSets from "../../dist/schemas/validators.cjs";
import { stepActions } from "../stepActions.ts";
import { actionField, commonOptions, fieldFor, variantIndex, validateWith, describeStep } from "./model.ts";

export { describeStep };

const validators = validatorSets.mutating;
const SCALARS = new Set(["string", "number", "boolean", "enum"]);
const LOCATOR_KEYS = ["selector", "elementText", "elementId", "elementTestId", "elementClass", "elementAttribute", "elementAria", "elementImage"];

const CSS = `
/* Hosts theme the editor with --dd-editor-* properties; these are the defaults. */
:host {
  --_fg: var(--dd-editor-fg, #1d2433);
  --_bg: var(--dd-editor-bg, #fff);
  --_border: var(--dd-editor-border, #e3e6eb);
  --_control-border: var(--dd-editor-control-border, #d5d9e0);
  --_muted: var(--dd-editor-muted, #5b6475);
  --_accent: var(--dd-editor-accent, #c2410c);
  --_error: var(--dd-editor-error, #b91c1c);
}
@media (prefers-color-scheme: dark) {
  :host {
    --_fg: var(--dd-editor-fg, #e6e9ef);
    --_bg: var(--dd-editor-bg, #1f2430);
    --_border: var(--dd-editor-border, #353c4a);
    --_control-border: var(--dd-editor-control-border, #4a5263);
    --_muted: var(--dd-editor-muted, #a3abb9);
    --_accent: var(--dd-editor-accent, #fb923c);
    --_error: var(--dd-editor-error, #f87171);
  }
}
:host { display: block; max-width: 440px; font: 13px/1.4 system-ui, sans-serif; color: var(--_fg); }
* { box-sizing: border-box; }
code { font: 12px ui-monospace, Menlo, Consolas, monospace; }
h2 { font-size: 13px; margin: 0 0 6px; }
.test { margin-bottom: 16px; }
.steps { list-style: none; margin: 8px 0; padding: 0; }
.step { border: 1px solid var(--_border); border-radius: 8px; margin-bottom: 6px; background: var(--_bg); }
.step.open { border: 2px solid var(--_accent); }
.row { display: flex; align-items: center; gap: 2px; padding: 2px 4px; }
.summary { flex: 1; text-align: left; border: 0; background: none; padding: 6px 4px; font: inherit; color: inherit; cursor: pointer; }
.bad { color: var(--_error); font-weight: 700; padding: 0 4px; }
.row button:not(.summary), .remove, .tabs button, .add-item, .pick { border: 1px solid var(--_control-border); background: var(--_bg); border-radius: 8px; font: inherit; padding: 2px 8px; cursor: pointer; color: inherit; }
button:disabled { opacity: .4; cursor: default; }
.body { padding: 4px 10px 10px; border-top: 1px solid var(--_border); }
.tabs { display: flex; gap: 4px; margin: 6px 0 10px; }
.tabs [aria-selected="true"] { border-color: var(--_accent); color: var(--_accent); }
.field { margin: 0 0 10px; }
fieldset { border: 1px solid var(--_border); border-radius: 8px; padding: 6px 10px; margin: 0 0 10px; min-width: 0; }
legend { padding: 0 4px; display: flex; gap: 6px; align-items: center; }
label { display: block; margin-bottom: 2px; }
.req { color: var(--_accent); font-size: 11px; margin-left: 6px; }
input[type=text], input[type=number], select, textarea { width: 100%; border: 1px solid var(--_control-border); border-radius: 8px; padding: 5px 8px; font: inherit; color: inherit; background: var(--_bg); }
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
    case "object": case "map": return {};
    case "list": return [""];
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

function starter(action) {
  const example = schemas[`${action}_v3`]?.examples?.[0];
  return { [action]: example !== undefined ? structuredClone(example) : initialFor(actionField(schemas, action)) };
}

class TestEditor extends HTMLElement {
  #spec = { tests: [{ steps: [] }] };
  #open = null;
  #view = "fields";
  #live = null;

  static get observedAttributes() {
    return ["pick"];
  }

  constructor() {
    super();
    this.attachShadow({ mode: "open" });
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

  /** Appends a step. `open: false` leaves it collapsed, and the open step open. */
  addStep(step, test = 0, { open = true } = {}) {
    this.#spec.tests ??= [];
    const t = (this.#spec.tests[test] ??= { steps: [] });
    t.steps ??= [];
    t.steps.push(structuredClone(step));
    if (open) {
      this.#open = { t: test, s: t.steps.length - 1 };
      this.#view = "fields";
    }
    this.#render();
    this.#changed();
  }

  validate() {
    return validateWith(validators.spec_v3, this.#spec);
  }

  #changed() {
    this.dispatchEvent(new CustomEvent("change", { detail: { spec: this.spec, valid: this.validate().valid } }));
  }

  #restructured() {
    this.#render();
    this.#changed();
  }

  /** A value changed in place: refresh the open step's summary and errors without redrawing its fields. */
  #edited() {
    const { test, si, ctx, summary, badge } = this.#live;
    const step = test.steps[si];
    summary.textContent = describeStep(step);
    const errors = validateWith(validators.step_v3, step).errors;
    badge.hidden = !errors.length;
    this.#showErrors(ctx, errors);
    this.#changed();
  }

  #render() {
    this.#live = null;
    this.shadowRoot.replaceChildren(h("style", {}, CSS), ...(this.#spec.tests || []).map((t, ti) => this.#renderTest(t, ti)));
  }

  #renderTest(test, ti) {
    const id = nextId();
    return h(
      "section",
      { class: "test" },
      h("h2", {}, `Test ${ti + 1}`),
      h("label", { for: id }, h("code", {}, "description")),
      h("input", {
        id,
        type: "text",
        "data-path": `/tests/${ti}/description`,
        value: test.description ?? "",
        oninput: (e) => {
          if (e.target.value) test.description = e.target.value;
          else delete test.description;
          this.#changed();
        },
      }),
      h("ol", { class: "steps" }, (test.steps || []).map((step, si) => this.#renderStep(test, ti, step, si))),
      h(
        "select",
        {
          class: "add",
          "aria-label": "Add a step",
          onchange: (e) => e.target.value && this.addStep(starter(e.target.value), ti),
        },
        h("option", { value: "" }, "+ Add a step"),
        stepActions.map((a) => h("option", { value: a }, a))
      )
    );
  }

  #renderStep(test, ti, step, si) {
    const n = si + 1;
    const last = test.steps.length - 1;
    const open = this.#open?.t === ti && this.#open?.s === si;
    const errors = validateWith(validators.step_v3, step).errors;
    const summary = h(
      "button",
      {
        type: "button",
        class: "summary",
        "aria-expanded": String(open),
        onclick: () => {
          this.#open = open ? null : { t: ti, s: si };
          this.#view = "fields";
          this.#render();
        },
      },
      describeStep(step)
    );
    const badge = h("span", { class: "bad", title: "This step has errors.", hidden: !errors.length }, "!");
    const li = h(
      "li",
      { class: open ? "step open" : "step" },
      h(
        "div",
        { class: "row" },
        summary,
        badge,
        h("button", { type: "button", "aria-label": `Move step ${n} up`, disabled: si === 0, onclick: () => this.#move(test, ti, si, -1) }, "↑"),
        h("button", { type: "button", "aria-label": `Move step ${n} down`, disabled: si === last, onclick: () => this.#move(test, ti, si, 1) }, "↓"),
        h("button", { type: "button", "aria-label": `Delete step ${n}`, onclick: () => this.#remove(test, ti, si) }, "✕")
      )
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
    this.#restructured();
  }

  #remove(test, ti, si) {
    test.steps.splice(si, 1);
    if (this.#open?.t === ti) {
      if (this.#open.s === si) this.#open = null;
      else if (this.#open.s > si) this.#open.s--;
    }
    this.#restructured();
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
    for (const [k, raw] of Object.entries(field.schema.properties || {})) {
      const f = fieldFor(schemas, raw, field.file);
      if (f.schema.readOnly) continue;
      const present = k in obj;
      const isRequired = required.includes(k);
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

if (!customElements.get("dd-test-editor")) customElements.define("dd-test-editor", TestEditor);
