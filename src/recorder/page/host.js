// The recorder page (ADR 01270): hosts <dd-test-editor> and the inspector.
// Talks to the CLI's local server; the browser extension supplies its own
// transport as `window.ddRecorderApi(path, body)` before this script runs.
// `eventsToSteps`, `suggestUses`, and `actionsFor` come from /recorder.js.
import "./editor.js";

const $ = (id) => document.getElementById(id);
const token = new URLSearchParams(location.search).get("token") || "";
const api =
  window.ddRecorderApi ||
  (async (path, body) => {
    // No answer at all means the CLI stopped and closed its server.
    const res = await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      headers: { "x-dd-token": token, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).catch(() => {
      throw Object.assign(new Error("Recording stopped."), { stopped: true });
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
// held back until the next one arrives, and added at save.
let added = 0;
let pending = null;
let url = "";
let lastPick = 0;
const fullSpec = () => {
  const spec = structuredClone(editor.spec);
  if (pending) spec.tests[0].steps.push(pending);
  return spec;
};
const flushPending = () => {
  if (pending) {
    editor.addStep(pending);
    added++;
  }
  pending = null;
};

// Picks: from the editor's "Pick on the page", or the inspector.
let pickFor = null; // { resolve } while the editor waits for a locator.
const requestPick = async () => {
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

// Set once the save lands: the server closes, so polling and saving stop.
let saved = false;
const events = [];
async function poll() {
  if (saved) return;
  try {
    // Fetch only the new events; convert them all, since typing can span polls.
    const state = await api(`/api/state?since=${events.length}`);
    events.push(...state.events);
    const nav = state.events.filter((e) => e.type === "navigate").at(-1);
    if (nav) url = nav.url;
    const steps = eventsToSteps(events);
    while (added < steps.length - 1) editor.addStep(steps[added++]);
    pending = steps.length > added ? steps[steps.length - 1] : null;
    if (state.pick && state.pick.id !== lastPick) {
      lastPick = state.pick.id;
      onPick(state.pick.element);
    }
    $("recDot").hidden = !state.recording;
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
    $("element").innerHTML = `<p><code>&lt;${esc(element.tag)}&gt;</code>${label}</p>`;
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
  const groups = actionsFor(element, locator, { url, target: target || undefined });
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
    ${needsTarget ? '<button class="plain" id="pickTarget">Pick the drop target</button>' : '<button class="primary" id="add">Add this step</button>'}</div>`;
  if (needsTarget)
    $("pickTarget").onclick = () => {
      waitingForTarget = true;
      requestPick().catch((err) => status(err.message, true));
    };
  else
    $("add").onclick = () => {
      flushPending();
      editor.addStep(structuredClone(action.step));
      show("tabSteps");
      status(`Added: ${action.title}.`);
    };
}

$("save").onclick = async () => {
  flushPending(); // So the check below covers every step that's saved.
  const { valid } = editor.validate();
  if (!valid) return status("Couldn't save: fix the steps marked in red first.", true);
  try {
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
