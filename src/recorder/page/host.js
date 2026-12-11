// The recorder page (ADR 01270): hosts <dd-test-editor> and the inspector.
// Talks to the CLI's local server; the browser extension supplies its own
// transport as `window.ddRecorderApi(path, body)` before this script runs.
// `eventsToSteps`, `suggestUses`, and `actionsFor` come from /recorder.js.
import { describeStep } from "./editor.js";

const $ = (id) => document.getElementById(id);
// The token arrives in the URL; keep it for reloads in this tab only, and take
// it out of the address bar and history so other pages can't read it there.
const token = new URLSearchParams(location.search).get("token") || sessionStorage.getItem("ddToken") || "";
if (location.search.includes("token=")) {
  sessionStorage.setItem("ddToken", token);
  history.replaceState(null, "", location.pathname);
}
const api =
  window.ddRecorderApi ||
  (async (path, body) => {
    // No answer at all means the CLI stopped and closed its server.
    const res = await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      headers: { "x-dd-token": token, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).catch(() => {
      throw Object.assign(new Error(mode === "inspect" ? "Inspection stopped." : "Recording stopped."), { stopped: true });
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || "Couldn't reach the recorder.");
    return data;
  });

const editor = document.querySelector("dd-test-editor");
const status = (text, error = false) => {
  $("status").textContent = text;
  $("status").classList.toggle("error", error);
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// Tabs.
const show = (tab) => {
  for (const [id, panel] of [["tabSteps", "steps"], ["tabInspect", "inspect"]]) {
    $(id).setAttribute("aria-selected", String(id === tab));
    $(panel).hidden = id !== tab;
  }
};
$("tabSteps").onclick = () => show("tabSteps");
$("tabInspect").onclick = () => show("tabInspect");

// Recorded steps. The last recorded step can still grow (typing), so it's
// held back until the next one arrives, and added at save. Meanwhile it
// shows below the steps, marked in progress (ADR 01277).
let added = 0;
let pending = null;
let url = "";
let lastPick = 0;
const fullSpec = () => {
  const spec = structuredClone(editor.spec);
  if (pending) spec.tests[0].steps.push(pending);
  return spec;
};
const showPending = () => {
  $("pending").hidden = !pending;
  $("pending").textContent = pending ? `In progress: ${describeStep(pending)}` : "";
};
const flushPending = () => {
  if (pending) {
    editor.addStep(pending, 0, { open: false });
    added++;
  }
  pending = null;
  showPending();
};

// Inspect mode (ADR 01271): `doc-detective inspect` serves the window. Each
// surface shows a screenshot and its element tree; picks come from those, and
// every action runs through the session's `do` before it's added.
let mode = "record";
let surfaces = [];
let surface = null; // The selected surface: { name, kind, platform }.
let nodes = [];
const inspect = async (body) => {
  const response = await api("/api/inspect", body);
  if (!response.ok) throw new Error(response.message);
  return response.result;
};

function renderSurfaces() {
  $("surfaces").innerHTML = surfaces
    .map((s) => `<button class="plain" data-name="${esc(s.name)}" aria-pressed="${s.name === surface?.name}">${esc(s.name)} <span class="muted">${s.kind === "app" ? "app" : "page"}</span></button>`)
    .join("");
  for (const b of $("surfaces").querySelectorAll("button")) b.onclick = () => selectSurface(surfaces.find((s) => s.name === b.dataset.name));
}

function selectSurface(s) {
  surface = s;
  renderSurfaces();
  refresh();
}

// Reads the selected surface's tree and screenshot. Refs go stale after every step.
async function refresh() {
  if (!surface) return;
  const name = surface.name;
  try {
    nodes = await inspect({ op: "tree", surface: name });
    renderTree();
    const res = await fetch(`/api/screenshot?surface=${encodeURIComponent(name)}`, { headers: { "x-dd-token": token } });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || "Couldn't take a screenshot.");
    const old = $("shot").src;
    $("shot").src = URL.createObjectURL(await res.blob());
    if (old.startsWith("blob:")) URL.revokeObjectURL(old);
  } catch (err) {
    status(err.message, true);
  }
}

function renderTree() {
  const q = $("find").value.trim().toLowerCase();
  const rows = [];
  const walk = (n, depth) => {
    const label = n.name || n.text || "";
    if (!q || `${n.text || ""} ${n.name || ""} ${n.role || ""} ${n.id || ""}`.toLowerCase().includes(q))
      rows.push(
        `<li><button class="node" data-ref="${esc(n.ref)}" style="padding-left:${q ? 4 : 4 + depth * 12}px"><code>${esc(n.role || "")}</code> ${esc(label.slice(0, 60))}${n.id ? ` <span class="muted">#${esc(n.id)}</span>` : ""}</button></li>`
      );
    for (const c of n.children || []) walk(c, depth + 1);
  };
  for (const n of nodes) walk(n, 0);
  $("tree").innerHTML = rows.join("");
  for (const b of $("tree").querySelectorAll(".node")) b.onclick = () => pickNode(flatten(nodes).find((n) => n.ref === b.dataset.ref));
}
$("find").oninput = () => renderTree();
$("refresh").onclick = () => refresh();
$("find").onkeydown = (e) => {
  if (e.key === "Enter") $("tree").querySelector(".node")?.click();
};

// The screenshot's pixels are the tree's bounds, scaled to the shown size.
$("shot").onclick = (e) => {
  const img = e.currentTarget;
  const r = img.getBoundingClientRect();
  const node = hitTest(nodes, ((e.clientX - r.left) * img.naturalWidth) / r.width, ((e.clientY - r.top) * img.naturalHeight) / r.height);
  if (node) pickNode(node);
  else status("Couldn't find an element there. Pick one from the list.", true);
};

async function pickNode(node) {
  try {
    const { locators, groups } = await inspect({ op: "suggest", ref: node.ref });
    const goTo = groups.flatMap((g) => g.actions).find((a) => a.id === "goTo");
    if (goTo?.step) url = goTo.step.goTo;
    const picked =
      surface.kind === "app"
        ? { role: node.role, text: node.text || "", locators }
        : { tag: node.role, text: node.text || "", field: /^(input|textarea|select|textbox|searchbox|combobox)$/.test(node.role || ""), locators };
    onPick(picked);
  } catch (err) {
    status(err.message, true);
  }
}

// With more than one surface, an element step names the surface it was picked on.
// `LOCATOR_KEYS` comes from /recorder.js, the same list the session uses.
function onSurface(step) {
  const value = Object.values(step)[0];
  if (surfaces.length < 2 || !value || typeof value !== "object" || Array.isArray(value) || "surface" in value) return step;
  if (!LOCATOR_KEYS.some((k) => k in value)) return step;
  value.surface = surface.kind === "app" ? { app: surface.name } : surface.name === "chrome" ? "chrome" : { browser: "chrome", name: surface.name };
  return step;
}

// Once a second surface starts, the session tags earlier element steps with
// their surface. Copy those tags onto the editor's steps, keeping the user's
// edits, but only while the two step lists still line up one-to-one.
function syncSurfaceTags(kept) {
  const spec = editor.spec;
  const steps = spec.tests?.[0]?.steps ?? [];
  if (steps.length !== kept.length) return;
  let changed = false;
  steps.forEach((step, i) => {
    const [action] = Object.keys(step);
    const from = kept[i][action];
    const to = step[action];
    if (!from?.surface || !to || typeof to !== "object" || Array.isArray(to) || "surface" in to) return;
    to.surface = from.surface;
    changed = true;
  });
  if (changed) editor.spec = spec;
}

async function runAndAdd(action) {
  flushPending(); // A recorded step that came first stays first.
  $("add").disabled = true;
  status(`Running: ${action.title}.`);
  try {
    const { index } = await inspect({ op: "do", step: onSurface(structuredClone(action.step)) });
    const spec = await inspect({ op: "steps" });
    editor.addStep(spec.tests[0].steps[index], 0, { open: false });
    syncSurfaceTags(spec.tests[0].steps);
    status(`Added: ${action.title}.`);
    element = locator = target = chosen = null;
    render();
  } catch (err) {
    status(err.message, true);
    if ($("add")) $("add").disabled = false;
    if (err.stopped) return; // The session is gone: keep "Inspection stopped." showing.
  }
  // The step ran, or tried to, so the screen may have changed.
  await refresh();
}

// Picks: from the editor's "Pick on the page", or the inspector.
let pickFor = null; // { resolve } while the editor waits for a locator.
const requestPick = async () => {
  if (mode === "inspect") {
    show("tabInspect");
    return status("Click an element in the screenshot, or pick one from the list.");
  }
  await api("/api/pick", {});
  status("Click an element on the page. Escape cancels.");
};
editor.addEventListener("pickrequest", (e) => {
  pickFor = e.detail;
  requestPick().catch((err) => status(err.message, true));
});

let draftTimer;
editor.addEventListener("change", () => {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => saved || api("/api/draft", fullSpec()).catch(() => {}), 300);
});

// The password variables the test types (ADR 01272), beside Save.
let recording = false;
function showVariables() {
  $("vars").textContent = variablesNotice(passwordVariables(fullSpec())).replace(/\. .*$/, ".");
}
editor.addEventListener("change", showVariables);

// Set once the save lands: the server closes, so polling and saving stop.
let saved = false;
let treeTimer;
const events = [];
async function poll() {
  if (saved) return;
  try {
    // Fetch only the new events; convert them all, since typing can span polls.
    const state = await api(`/api/state?since=${events.length}`);
    events.push(...state.events);
    if (state.mode === "inspect" && mode !== "inspect") {
      mode = "inspect";
      $("surfaceBox").hidden = false;
      $("pick").hidden = $("pickHint").hidden = true;
      show("tabInspect");
      // Start from what the session kept, such as the `--app` surface's `startSurface`.
      editor.spec = await inspect({ op: "steps" });
    }
    if (state.surfaces && JSON.stringify(state.surfaces) !== JSON.stringify(surfaces)) {
      const grew = state.surfaces.length > surfaces.length;
      surfaces = state.surfaces;
      if (grew && mode === "inspect") syncSurfaceTags((await inspect({ op: "steps" })).tests[0].steps);
      // A surface that just started becomes the selected one, as it's the active one.
      if (grew || !surfaces.some((s) => s.name === surface?.name)) selectSurface(surfaces.at(-1));
      else renderSurfaces();
    }
    const nav = state.events.filter((e) => e.type === "navigate").at(-1);
    if (nav) url = nav.url;
    const steps = eventsToSteps(events);
    while (added < steps.length - 1) editor.addStep(steps[added++], 0, { open: false });
    pending = steps.length > added ? steps[steps.length - 1] : null;
    showPending();
    // A recorded step means the app's screen changed: once events settle, read it again.
    if (mode === "inspect" && state.events.length) {
      clearTimeout(treeTimer);
      treeTimer = setTimeout(refresh, 1000);
    }
    if (state.pick && state.pick.id !== lastPick) {
      lastPick = state.pick.id;
      onPick(state.pick.element);
    }
    $("recDot").hidden = !state.recording;
    recording = state.recording;
    showVariables();
  } catch (err) {
    if (err.stopped && !saved) {
      $("recDot").hidden = true;
      return status(err.message);
    }
    if (!saved) status(err.message, true);
  }
  if (!saved) setTimeout(poll, 500);
}

// Inspector.
let element = null;
let locator = null;
let locators = []; // The picked element's suggestions, best first.
let target = null;
let waitingForTarget = false;
let chosen = null;

function onPick(picked) {
  status("");
  const suggested = suggestUses(picked);
  const best = suggested.locator;
  if (pickFor) {
    pickFor.resolve(best);
    pickFor = null;
    waitingForTarget = false; // The editor's pick cancels a target pick.
    return;
  }
  if (waitingForTarget) {
    target = best;
    waitingForTarget = false;
  } else {
    element = picked;
    locator = best;
    locators = suggested.locators;
    target = null;
  }
  show("tabInspect");
  render();
}

$("pick").onclick = () => requestPick().catch((err) => status(err.message, true));
$("search").oninput = () => renderActions();

function render() {
  if (!element) {
    $("element").innerHTML = "";
    $("ways").innerHTML = "";
  } else {
    const label = element.text ? ` “${esc(element.text.slice(0, 60))}”` : "";
    $("element").innerHTML = `<p><code>&lt;${esc(element.tag || element.role)}&gt;</code>${label}</p>`;
    $("ways").innerHTML =
      `<h2>Ways to find it</h2>` +
      locators
        .map(
          (l, i) => `<label class="loc"><input type="radio" name="loc" value="${i}" ${JSON.stringify(l.locator) === JSON.stringify(locator) ? "checked" : ""}>
            <code>${esc(JSON.stringify(l.locator))}</code><span class="badge ${esc(l.rating)}">${esc(l.rating)}</span>
            <span class="note muted">${esc(l.note)}</span></label>`
        )
        .join("");
    $("ways").onchange = (e) => {
      locator = locators[Number(e.target.value)].locator;
      renderActions();
    };
  }
  renderActions();
}

function renderActions() {
  const q = $("search").value.trim().toLowerCase();
  const groups = actionsFor(element, locator, { url, target: target || undefined, surface: surface?.kind });
  $("actions").innerHTML = groups
    .map((g) => {
      const rows = g.actions.filter((a) => !q || `${a.title} ${a.action} ${a.why}`.toLowerCase().includes(q));
      if (!rows.length) return "";
      return `<h2>${esc(g.name)}</h2>` + rows
        .map(
          (a) => `<button class="action" data-id="${esc(a.id)}" ${a.unavailable ? "disabled" : ""} aria-pressed="${chosen === a.id}">
            ${a.recommended ? '<span class="star" title="Recommended">★</span> ' : ""}${esc(a.title)} <code class="muted">${esc(a.action)}</code>
            <span class="why">${esc(a.unavailable || a.why)}</span></button>`
        )
        .join("");
    })
    .join("");
  for (const b of $("actions").querySelectorAll(".action")) b.onclick = () => choose(b.dataset.id);
  renderChosen(groups.flatMap((g) => g.actions).find((a) => a.id === chosen));
}

function choose(id) {
  chosen = id;
  renderActions();
}

function renderChosen(action) {
  if (!action || action.unavailable) return ($("chosen").innerHTML = "");
  const needsTarget = action.needs === "target";
  $("chosen").innerHTML = `<div class="card"><strong>${esc(action.title)}</strong><p class="muted">${esc(action.why)}</p>
    <pre>${esc(JSON.stringify(action.step, null, 2))}</pre>
    ${needsTarget ? '<button class="plain" id="pickTarget">Pick the drop target</button>' : `<button class="primary" id="add">${mode === "inspect" ? "Run and add" : "Add this step"}</button>`}</div>`;
  if (needsTarget)
    $("pickTarget").onclick = () => {
      waitingForTarget = true;
      requestPick().catch((err) => status(err.message, true));
    };
  else if (mode === "inspect") $("add").onclick = () => runAndAdd(action);
  else
    $("add").onclick = () => {
      flushPending();
      editor.addStep(structuredClone(action.step), 0, { open: false });
      show("tabSteps");
      status(`Added: ${action.title}.`);
    };
}

$("save").onclick = async () => {
  flushPending(); // So the check below covers every step that's saved.
  const { valid } = editor.validate();
  if (!valid) return status("Couldn't save: fix the steps marked in red first.", true);
  try {
    if (mode === "inspect") {
      // `record --app` saves through the recording, as `record <url>` does.
      if (recording) {
        const { output } = await api("/api/save", fullSpec());
        saved = true;
        $("save").disabled = true;
        return status(`Saved to ${output}. You can close this window.`);
      }
      const { output, steps } = await inspect({ op: "save", spec: fullSpec() });
      return status(`Saved ${steps} step${steps === 1 ? "" : "s"} to \`${output}\`. You can close this window.`);
    }
    const { output } = await api("/api/save", fullSpec());
    saved = true;
    $("save").disabled = true;
    status(`Saved to ${output}. You can close this window.`);
  } catch (err) {
    status(err.message, true);
  }
};

render();
poll();
