// <doc-detective-run>: runs a Doc Detective spec's network steps in the reader's
// browser. Nothing runs on load; the runner chunk (core + validators) loads with
// import() on the first run, so this entry stays small.
import { collectVariables, isSecretName, isYamlSource, maskSecrets, operationMethod, toCurl, writeSteps } from "./helpers.js";
import type { SpecReport, RunEvent, StepResult } from "../core/portable/index.js";
import { redactUrlForOutput } from "../core/portable/helpers.js";

// A status line for an error: its own message when that already says what
// couldn't happen, or the message under `prefix`.
const because = (prefix: string, err: any) => {
  const message = String(err?.message ?? err);
  return /^Couldn't /.test(message) ? message : `${prefix}: ${message}`;
};

const STYLE = `
:host { display: block; font: var(--dd-font, 14px/1.5 system-ui, sans-serif); color: var(--dd-fg, #1f2328);
  background: var(--dd-bg, #fff); border: 1px solid var(--dd-border, #d0d7de); border-radius: var(--dd-radius, 8px);
  padding: 12px 16px; margin: 1em 0; }
h3 { margin: 0 0 8px; font-size: 1.05em; }
form { display: grid; gap: 6px; margin-bottom: 8px; }
label { display: grid; grid-template-columns: minmax(8em, max-content) 1fr; gap: 8px; align-items: center; font-family: var(--dd-mono, ui-monospace, monospace); font-size: .9em; }
.dd-hint { grid-column: 2; font-family: var(--dd-font, system-ui, sans-serif); color: var(--dd-muted, #59636e); }
input { font: inherit; padding: 4px 6px; border: 1px solid var(--dd-border, #d0d7de); border-radius: 4px; background: inherit; color: inherit; }
button { font: inherit; cursor: pointer; border-radius: 6px; padding: 4px 12px; border: 1px solid var(--dd-accent, #0969da); background: transparent; color: var(--dd-accent, #0969da); }
button.dd-run { background: var(--dd-accent, #0969da); color: var(--dd-accent-fg, #fff); }
button:disabled { opacity: .6; cursor: progress; }
:focus-visible { outline: 2px solid var(--dd-accent, #0969da); outline-offset: 2px; }
.dd-bar { display: flex; gap: 12px; align-items: center; }
.dd-about { margin-left: auto; font-size: .85em; color: var(--dd-muted, #59636e); }
.dd-confirm { padding: 8px 12px; border: 1px solid var(--dd-warn, #9a6700); border-radius: 6px; background: var(--dd-bg, #fff); color: var(--dd-fg, #1f2328); }
.dd-confirm p, .dd-confirm ul { margin: 0 0 8px; }
.dd-status { margin: 0; color: var(--dd-muted, #59636e); }
ol { list-style: none; padding: 0; margin: 8px 0 0; display: grid; gap: 6px; }
.dd-step { border-left: 4px solid var(--dd-border, #d0d7de); padding: 4px 8px; }
.dd-step[data-result="PASS"] { border-color: var(--dd-pass, #1a7f37); }
.dd-step[data-result="FAIL"] { border-color: var(--dd-fail, #cf222e); }
.dd-step[data-result="WARNING"] { border-color: var(--dd-warn, #9a6700); }
.dd-step[data-result="running"] { border-color: var(--dd-accent, #0969da); }
.dd-head { display: flex; gap: 8px; flex-wrap: wrap; align-items: baseline; }
.dd-action, .dd-target { font-family: var(--dd-mono, ui-monospace, monospace); font-size: .9em; }
.dd-result { font-weight: 600; margin-left: auto; }
.dd-desc { margin: 2px 0; }
pre { overflow: auto; max-height: 24em; font-size: .85em; background: var(--dd-code-bg, rgba(127,127,127,.1)); padding: 8px; border-radius: 4px; }
.dd-error { color: var(--dd-fail, #cf222e); }
`;

const META = ["description", "stepId", "variables", "assertions", "outputs", "if", "unsafe", "onPass", "onFail", "onWarning", "onSkip"];
const actionOf = (step: any) => Object.keys(step ?? {}).find((key) => !META.includes(key)) ?? "step";

const Base: typeof HTMLElement = (globalThis as any).HTMLElement ?? class {};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, any> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

export class DocDetectiveRun extends Base {
  #spec: any;
  #root!: ShadowRoot;
  #inputs: HTMLInputElement[] = [];
  #fields: Array<{ name: string; description?: string; default?: any }> = [];
  #rows: HTMLLIElement[][] = [];
  #button!: HTMLButtonElement;
  #status!: HTMLParagraphElement;
  #loaded?: Promise<void>;
  #running?: Promise<SpecReport>;
  // The latest run's variables: the inputs as the run started, plus what its
  // steps exported. Its results mask these, not what the form says now.
  #runEnv?: Record<string, string | undefined>;

  connectedCallback() {
    if (this.#root) return;
    this.#root = this.attachShadow({ mode: "open" });
    this.#root.append(el("style", { textContent: STYLE }));
    this.#setStatus("idle", "Loading the test…");
    this.#root.append(this.#status);
    this.#loaded = this.#load().catch((err) => this.#fail(because("Couldn't load the test", err)));
  }

  async #load() {
    if (document.readyState === "loading") await new Promise((done) => document.addEventListener("DOMContentLoaded", done, { once: true }));
    const src = this.getAttribute("src");
    let text: string;
    let contentType: string | null = null;
    if (src) {
      const res = await fetch(src, { credentials: "same-origin" });
      if (!res.ok) throw new Error(`${redactUrlForOutput(new URL(src, document.baseURI).href)} returned ${res.status}.`);
      contentType = res.headers.get("content-type");
      text = await res.text();
    } else {
      const inline = this.querySelector('script[type="application/json"]');
      if (!inline) throw new Error('set `src` or add a <script type="application/json"> child.');
      text = inline.textContent ?? "";
    }
    try {
      this.#spec = JSON.parse(text);
    } catch (err: any) {
      const yaml = isYamlSource(src, contentType);
      try {
        if (!yaml) throw err;
        this.#spec = (await import("yaml")).parse(text);
      } catch (parseError: any) {
        throw new Error(`it isn't valid ${yaml ? "YAML" : "JSON"} (${String(parseError?.message).split("\n")[0]}).`);
      }
    }
    if (this.#spec && typeof this.#spec === "object" && "arazzo" in this.#spec) await this.#fromArazzo(this.#spec, src);
    this.#render();
  }

  // An Arazzo document runs as the spec it translates to (ADR 01293): the
  // `workflow` attribute picks one workflow (and what it dependsOn), and the
  // workflow inputs become the form's fields.
  async #fromArazzo(doc: any, src: string | null) {
    const { arazzoToSpec, arazzoNeedsDescriptions, ArazzoTranslationError, unknownWorkflow } = await import("../core/portable/arazzo.js");
    const base = new URL(src ?? "", document.baseURI);
    const absolute = (url: string) => new URL(url, base).href;
    const workflowId = this.getAttribute("workflow") ?? undefined;
    // An unknown workflow fails translation before anything loads.
    if (workflowId && !doc.workflows?.some((wf: any) => wf.workflowId === workflowId)) {
      throw new ArazzoTranslationError([unknownWorkflow(workflowId)]);
    }
    let descriptions: Record<string, any> | undefined;
    if (arazzoNeedsDescriptions(doc)) {
      const { createBrowserHost } = await import("./browserHost.js");
      const openApi = createBrowserHost({ env: {} }).openApi;
      if (!openApi) throw new Error("this page can't load the OpenAPI descriptions the Arazzo document needs.");
      descriptions = {};
      for (const s of doc.sourceDescriptions ?? []) {
        if ((s.type ?? "openapi") === "openapi") descriptions[s.name] = await openApi.loadDescription(absolute(s.url));
      }
    }
    const { spec, inputs } = arazzoToSpec(doc, { workflowId, descriptions });
    for (const entry of spec.openApi ?? []) entry.descriptionPath = absolute(entry.descriptionPath);
    this.#spec = spec;
    this.#fields = inputs;
  }

  #render() {
    const spec = this.#spec;
    const title = this.getAttribute("title") || spec.description || spec.specId || "Doc Detective test";
    const form = el("form", { className: "dd-inputs" });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      this.run().catch(() => {});
    });
    const fields = [...this.#fields];
    for (const name of collectVariables(spec)) if (!fields.some((f) => f.name === name)) fields.push({ name });
    this.#inputs = fields.map(({ name, description, default: value }) => {
      const secret = isSecretName(name);
      const input = el("input", { className: "dd-input", name, type: secret ? "password" : "text", autocomplete: "off", spellcheck: false });
      if (value !== undefined) input.value = String(value);
      const label = el("label", {}, name, input);
      if (description) {
        const hint = el("span", { className: "dd-hint", id: `dd-hint-${name}`, textContent: description });
        input.setAttribute("aria-describedby", hint.id);
        label.append(hint);
      }
      form.append(label);
      return input;
    });
    this.#button = el("button", { className: "dd-run", type: "submit", textContent: "Run" });
    // The reader page's slug, kept stable in docs/fern/docs.yml (`/run-widget`).
    const about = el("a", {
      className: "dd-about",
      href: "https://docs.doc-detective.com/run-widget",
      target: "_blank",
      rel: "noopener",
      textContent: "About this widget",
    });
    form.append(el("div", { className: "dd-bar" }, this.#button, this.#status, about));
    const list = el("ol", { className: "dd-steps" });
    this.#rows = (spec.tests ?? []).map((test: any) =>
      (test.steps ?? []).map((step: any) => {
        const row = el("li", { className: "dd-step" });
        row.dataset.result = "";
        this.#fillRow(row, step);
        list.append(row);
        return row;
      })
    );
    this.#root.append(el("h3", { textContent: title }), form, list);
    this.#setStatus("idle", "Ready. Nothing runs until you select Run.");
  }

  // The secret-named values in `env`: a run's variables, or else the form's.
  #secrets(env?: Record<string, string | undefined>) {
    const source = env ?? Object.fromEntries(this.#inputs.map((input) => [input.name, input.value]));
    return Object.fromEntries(Object.entries(source).filter(([name, value]) => isSecretName(name) && value)) as Record<string, string>;
  }

  #fillRow(row: HTMLLIElement, step: any, result?: StepResult) {
    const action = actionOf(step);
    const env = result ? this.#runEnv : undefined;
    const shown = maskSecrets(result ?? step, Object.values(this.#secrets(env)));
    const head = el("div", { className: "dd-head" }, el("span", { className: "dd-action", textContent: action }));
    if (action === "httpRequest") {
      const req = typeof shown.httpRequest === "string" ? { url: shown.httpRequest } : shown.httpRequest ?? {};
      head.append(el("span", { className: "dd-target", textContent: `${String(req.method ?? "get").toUpperCase()} ${req.url ?? req.openApi?.operationId ?? ""}` }));
    } else if (typeof shown[action] === "string") {
      head.append(el("span", { className: "dd-target", textContent: shown[action] }));
    }
    if (shown.description) head.append(el("span", { textContent: shown.description }));
    const children: Node[] = [head];
    if (result) {
      head.append(el("span", { className: "dd-result", textContent: result.result }));
      // Routing can run a step more than once: retries add attempts, and a
      // `goToStep` jump back adds visits (ADR 01291).
      const runs = [result.attempts && `${result.attempts} attempts`, result.visit && `visit ${result.visit}`].filter(Boolean).join(", ");
      if (runs) head.append(el("span", { className: "dd-runs", textContent: runs }));
      children.push(el("p", { className: "dd-desc", textContent: shown.resultDescription }));
      const details = action === "httpRequest" ? { request: shown.httpRequest, response: shown.outputs?.response ?? shown.outputs } : shown.outputs;
      if (details !== undefined) {
        children.push(
          el("details", {}, el("summary", { textContent: action === "httpRequest" ? "Request and response" : "Outputs" }), el("pre", { textContent: JSON.stringify(details, null, 2) }))
        );
      }
    }
    if (action === "httpRequest") {
      const copy = el("button", { type: "button", className: "dd-curl", textContent: "Copy as curl" });
      copy.addEventListener("click", async () => {
        // No clipboard on insecure pages; say so rather than claim a copy.
        const copied = navigator.clipboard
          ? await navigator.clipboard.writeText(toCurl((result ?? step).httpRequest, this.#secrets(env))).then(() => true, () => false)
          : false;
        copy.textContent = copied ? "Copied" : "Couldn't copy";
        setTimeout(() => (copy.textContent = "Copy as curl"), 1500);
      });
      head.append(copy);
    }
    row.replaceChildren(...children);
  }

  #setStatus(status: string, message: string) {
    this.setAttribute("status", status);
    if (!this.#status) this.#status = el("p", { className: "dd-status" });
    this.#status.setAttribute("role", "status");
    this.#status.setAttribute("aria-live", "polite");
    this.#status.textContent = message;
  }

  #fail(message: string) {
    this.#setStatus("error", message);
    this.#status.classList.add("dd-error");
  }

  /** Runs the spec. Resolves with the report; rejects if the reader cancels or the run can't start. */
  run(): Promise<SpecReport> {
    this.#running ??= this.#run().finally(() => {
      this.#running = undefined;
      if (this.#button) this.#button.disabled = false;
    });
    return this.#running;
  }

  // A modal <dialog> in the shadow root, not window.confirm(): confirm() blocks
  // the page and breaks automation that drives the widget, while showModal()
  // traps focus and closes on Escape natively. Escape resolves false, as Cancel does.
  #confirmWrites(writes: Array<{ method: string; url: string }>): Promise<boolean> {
    this.#button.disabled = true;
    this.#setStatus("confirming", "Confirm to run.");
    return new Promise((resolve) => {
      const yes = el("button", { className: "dd-confirm-yes", type: "button", textContent: "Run it" });
      const no = el("button", { className: "dd-confirm-no", type: "button", textContent: "Cancel" });
      const text = el("p", { id: "dd-confirm-text", textContent: "This test sends requests that can change data:" });
      const box = el(
        "dialog",
        { className: "dd-confirm" },
        text,
        el("ul", {}, ...writes.map((w) => el("li", { className: "dd-target", textContent: [w.method, w.url].filter(Boolean).join(" ") }))),
        el("div", { className: "dd-bar" }, yes, no),
      );
      box.setAttribute("aria-labelledby", text.id);
      box.addEventListener("close", () => {
        box.remove();
        this.#button.disabled = false;
        resolve(box.returnValue === "yes");
      });
      yes.addEventListener("click", () => box.close("yes"));
      no.addEventListener("click", () => box.close());
      const form = this.#button.closest("form");
      if (form) form.after(box);
      else this.#root.append(box);
      box.showModal();
      yes.focus();
    });
  }

  // How writeSteps learns an OpenAPI step's method: from the descriptions the
  // step would use, loaded as the run loads them. Undefined when no step needs it.
  async #methodOf(runner: typeof import("./runner.js"), config: any, baseUrl: string) {
    const tests: any[] = this.#spec.tests ?? [];
    if (!tests.some((test) => (test.steps ?? []).some((step: any) => step?.httpRequest?.openApi))) return undefined;
    const host = runner.createBrowserHost({ env: {}, baseUrl });
    const cache = new Map<string, Promise<any>>();
    const definitions = new Map<any, any[]>();
    // A step's own `descriptionPath` wins, as in httpRequest.
    const own = new Map<string, any>();
    for (const test of tests) {
      const testConfig = await runner.openApiDefinitionsFor({ config, spec: this.#spec, test, host, cache });
      definitions.set(test, testConfig.integrations?.openApi ?? []);
      for (const step of test.steps ?? []) {
        const path = step?.httpRequest?.openApi?.descriptionPath;
        if (path && !own.has(path)) own.set(path, await host.openApi!.loadDescription(path).catch(() => undefined));
      }
    }
    return (req: any, test: any) => {
      const op = typeof req.openApi === "string" ? { operationId: req.openApi } : req.openApi;
      if (!op.descriptionPath) return operationMethod(definitions.get(test) ?? [], op);
      const definition = own.get(op.descriptionPath);
      return definition ? operationMethod([{ definition }], { operationId: op.operationId }) : undefined;
    };
  }

  async #run(): Promise<SpecReport> {
    await this.#loaded;
    if (!this.#spec) throw new Error(this.#status.textContent ?? "Couldn't load the test.");
    // A relative OpenAPI path resolves against the spec's URL; the `openapi` attribute, against the page's.
    const src = this.getAttribute("src");
    const baseUrl = src ? new URL(src, document.baseURI).href : document.baseURI;
    const openapi = this.getAttribute("openapi");
    const config = openapi ? { integrations: { openApi: [{ name: "openapi", descriptionPath: new URL(openapi, document.baseURI).href }] } } : {};
    const confirm = this.getAttribute("confirm-writes") !== "false";
    let runner: typeof import("./runner.js");
    let writes: Array<{ method: string; url: string }> = [];
    // One snapshot of the inputs, taken before anything awaits, so the run
    // sends exactly what the confirmation showed.
    const inputs: Record<string, string> = Object.fromEntries(this.#inputs.map((input) => [input.name, input.value]));
    try {
      runner = await import("./runner.js");
      // Secret inputs stay as `$NAME`, so the prompt never shows them.
      const shown = Object.fromEntries(Object.entries(inputs).filter(([name]) => !isSecretName(name)));
      if (confirm) writes = writeSteps(this.#spec, await this.#methodOf(runner, config, baseUrl), shown);
    } catch (err: any) {
      this.#fail(because("Couldn't finish the run", err));
      throw err;
    }
    if (writes.length) {
      if (!(await this.#confirmWrites(writes))) {
        this.#setStatus("idle", "Run cancelled.");
        throw new Error("Run cancelled.");
      }
    }
    this.#button.disabled = true;
    this.#setStatus("running", "Running…");
    this.#status.classList.remove("dd-error");
    for (const row of this.#rows.flat()) {
      row.dataset.result = "";
    }
    try {
      const env: Record<string, string | undefined> = { ...inputs };
      this.#runEnv = env;
      const report = await runner.runSpec(this.#spec, { host: runner.createBrowserHost({ env, baseUrl }), config, onEvent: (event) => this.#onEvent(event) });
      const counts = report.tests.flatMap((t) => t.steps).reduce((acc: Record<string, number>, s) => ({ ...acc, [s.result]: (acc[s.result] ?? 0) + 1 }), {});
      this.#setStatus(report.result, `${report.result}: ${Object.entries(counts).map(([r, n]) => `${n} ${r}`).join(", ")}.`);
      return report;
    } catch (err: any) {
      this.#fail(because("Couldn't finish the run", err));
      throw err;
    }
  }

  #onEvent(event: RunEvent) {
    if (event.type === "step-start" || event.type === "step-retry") {
      const row = this.#rows[event.testIndex]?.[event.stepIndex];
      if (!row) return;
      row.dataset.result = "running";
    } else if (event.type === "test-end" && event.resultDescription) {
      // A test its `if` skipped runs no steps; its rows say why.
      const steps = this.#spec.tests[event.testIndex]?.steps ?? [];
      this.#rows[event.testIndex]?.forEach((row, i) => {
        row.dataset.result = "SKIPPED";
        this.#fillRow(row, steps[i], { ...steps[i], result: "SKIPPED", resultDescription: event.resultDescription! });
      });
    } else if (event.type === "step-end") {
      const row = this.#rows[event.testIndex]?.[event.stepIndex];
      if (!row) return;
      row.dataset.result = event.result.result;
      this.#fillRow(row, this.#spec.tests[event.testIndex].steps[event.stepIndex], event.result);
    }
  }
}

if ((globalThis as any).customElements && !customElements.get("doc-detective-run")) {
  customElements.define("doc-detective-run", DocDetectiveRun);
}
