// The recorder page (ADRs 01270, 01283): one column with <dd-test-editor>, the
// step being recorded, and an element panel that slides up after a pick.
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
      throw Object.assign(new Error("Recording stopped."), { stopped: true });
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || "Couldn't reach the recorder.");
    return data;
  });

const editor = document.querySelector("dd-test-editor");
const picker = document.querySelector("dd-action-picker");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// The footer: a message or error in place of the tip, which says how steps arrive.
let message = "";
let messageIsError = false;
const status = (text, error = false) => {
  message = text;
  messageIsError = error;
  showStatus();
};
function showStatus() {
  let tip = mode === "inspect" ? "Use the app to add steps." : "Click and type in Chrome to add steps.";
  // With run control, the tip says where new steps go (ADR 01284). Numbers shown are 1-based.
  if (control && !choosing) {
    const at = editor.insertionIndex(shown);
    tip += at >= testSteps().length ? " New steps go at the end." : at === 0 ? " New steps go before step 1." : ` New steps go after step ${at}.`;
  }
  $("status").textContent = message || tip;
  $("status").classList.toggle("error", !!message && messageIsError);
}

// The test the list shows: `--input`'s chosen test, else the one being built (ADR 01284).
let shown = 0;
let opened = null; // `--input`'s spec and chosen test, once loaded.
let choosing = false; // "Which test?" is up, so recorded steps wait for a test.
const testSteps = () => editor.spec.tests?.[shown]?.steps || [];

// Recorded steps. The last recorded step can still grow (typing), so it's
// held back until the next one arrives, and added at save. Meanwhile the
// editor shows it at the insertion point, recording (ADRs 01287, 01283, 01284).
let added = 0;
let pending = null;
let url = "";
let lastPick = 0;
const fullSpec = () => {
  const spec = structuredClone(editor.spec);
  if (pending && !choosing) (spec.tests[shown].steps ??= []).splice(editor.insertionIndex(shown), 0, pending);
  return spec;
};
const stepCount = () => testSteps().length;
// Set only on a change: setting it redraws the list.
let pendingShown = null;
const showPending = () => {
  const text = pending && !choosing ? describeStep(pending) : null;
  if (text !== pendingShown) editor.pending = pendingShown = text;
};
// Steps recorded during a run already happened on the page (`ran`).
const flushPending = () => {
  if (choosing) return;
  if (pending) {
    editor.addStep(pending, shown, { open: false, ran: true });
    added++;
  }
  pending = null;
  showPending();
};

// Run control (ADR 01284) runs in the page: each step through Try it's runner, without keeping it.
let control = null;
let stopAsked = false; // Stop during a run: its end says nothing.
const reasonOf = (message) => {
  const why = String(message).replace(/^Couldn't run the step[.:] /, "");
  return why.charAt(0).toUpperCase() + why.slice(1);
};
async function runStep(step, index) {
  // An opening startSurface for the app `--app` already started counts as already run.
  if (index < openingSteps(testSteps()) && opened?.alreadyOpen?.includes(JSON.stringify(step))) return { status: "PASS" };
  try {
    await paused(() => run({ step }, false));
  } catch (err) {
    return { status: "FAIL", message: err.reason || reasonOf(err.message) };
  }
  // The page the test went to, for the header and the element panel's goTo.
  if (step.goTo) {
    url = typeof step.goTo === "string" ? step.goTo : step.goTo.url;
    showHeader();
  }
  return { status: "PASS" };
}
function newControl() {
  control = createRunControl({
    steps: testSteps,
    runStep,
    onChange: (state) => {
      editor.debug = state;
      if (state.running) status(`Running step ${state.next + 1} of ${testSteps().length}.`);
    },
  });
  editor.debug = control.state();
}
function report(result, opening = false) {
  if (stopAsked) return status("");
  if (result.status === "failed") {
    const last = result.ran.at(-1);
    return status(`Couldn't run step ${last.index + 1}. ${last.message || "It failed."}`, true);
  }
  if (result.status === "paused") return status(`${opening ? "Opened the test. " : ""}Paused before step ${result.next + 1}.`);
  status("Ran to the end.");
}
async function runAction({ action, index }) {
  if (!control) return;
  if (action === "pause") return control.pause();
  if (action === "breakpoint") return control.toggleBreakpoint(index);
  if (action === "stop") {
    stopAsked = true;
    control.stop();
    return status("");
  }
  if (action === "runFrom") {
    control.seek(index);
    return status(`Paused before step ${index + 1}.`);
  }
  stopAsked = false;
  report(await (action === "step" ? control.step() : control.run(action === "runTo" ? { to: index } : {})));
  if (mode === "inspect") await refresh();
}
editor.addEventListener("runrequest", (e) => runAction(e.detail).catch((err) => status(err.message, true)));
// Keep run control's marks on the steps they belong to.
editor.addEventListener("stepchange", ({ detail: d }) => {
  if (!control || d.test !== shown) return;
  if (d.kind === "inserted") control.inserted(d.at, { ran: d.ran });
  else if (d.kind === "removed") control.removed(d.at);
  else if (d.kind === "moved") control.moved(d.from, d.to);
  // "Paused before step 3." would now name the wrong step: the tip says where things are instead.
  if (!messageIsError) status("");
});

// Opens test `i`: its opening goTo and startSurface steps run, so the page is where it starts.
async function showTest(i) {
  flushPending(); // Steps recorded so far stay where they were recorded, in their test.
  control?.stop();
  choosing = false;
  shown = i;
  editor.test = i;
  editor.hidden = false;
  $("chooser").hidden = true;
  $("testPick").hidden = testChoices(editor.spec).length < 2;
  $("testMenu").value = String(i);
  newControl();
  status("");
  showFooter();
  const steps = testSteps();
  const n = openingSteps(steps);
  if (!n) return;
  stopAsked = false;
  report(await control.run(n < steps.length ? { to: n } : {}), true);
}
const openTest = (i) => showTest(i).catch((err) => status(err.message, true));
// "Which test?": each test's name, description, and step count.
function showChooser() {
  choosing = true;
  editor.hidden = true;
  $("chooser").hidden = false;
  $("choices").innerHTML = testChoices(editor.spec)
    .map(
      (c) =>
        `<li><button type="button" data-index="${c.index}"><b>${esc(c.label)}</b>${c.description ? `<span class="muted">${esc(c.description)}</span>` : ""}<span class="muted">${c.steps} step${c.steps === 1 ? "" : "s"}</span></button></li>`
    )
    .join("");
  for (const b of $("choices").querySelectorAll("button")) b.onclick = () => openTest(Number(b.dataset.index));
  showFooter();
}
$("testMenu").onchange = () => openTest(Number($("testMenu").value));
function loadOpened(state) {
  opened = state;
  editor.spec = opened.spec;
  $("testMenu").innerHTML = testChoices(opened.spec).map((c) => `<option value="${c.index}">${esc(c.label)}</option>`).join("");
  if (opened.test === null) showChooser();
  else openTest(opened.test);
}

// Header: a red dot while recording, grey while a step runs, none once stopped.
let recording = true;
let busy = 0;
function showHeader() {
  $("recDot").hidden = !recording && !busy;
  $("recDot").classList.toggle("paused", busy > 0);
  $("mode").textContent = busy ? "Paused" : recording ? "Recording" : "Stopped";
  let where = surface?.name || "";
  if (mode !== "inspect" && url) {
    try {
      where = new URL(url).host || url;
    } catch {
      where = url;
    }
  }
  $("where").textContent = where;
}
async function paused(work) {
  busy++;
  showHeader();
  try {
    return await work();
  } finally {
    busy--;
    showHeader();
  }
}

// Footer: the step count and the variables the test uses.
function showFooter() {
  const n = stepCount();
  const tests = (editor.spec.tests || []).length;
  $("count").textContent = choosing ? `${tests} tests` : `${n} step${n === 1 ? "" : "s"}`;
  const spec = fullSpec();
  const names = [...new Set([...JSON.stringify(spec).matchAll(/\$[A-Z_][A-Z0-9_]*\b(?!\$)/g)].map((m) => m[0]))];
  $("vars").innerHTML = names.length ? `Variables: ${names.map((v) => `<code>${esc(v)}</code>`).join(", ")}` : "";
  // The password variables the test types (ADR 01272) say where to set them.
  $("vars").title = variablesNotice(passwordVariables(spec));
  showPending();
}

// Inspect mode (ADR 01271): `record --app` serves the window. Each
// surface shows a screenshot and its element tree; picks come from those, and
// every action runs through the session's `do` before it's added.
let mode = "record";
let canRun = false; // `record <url>` runs steps on the page; the extension can't.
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
    .map((s) => `<button class="btn quiet" data-name="${esc(s.name)}" aria-pressed="${s.name === surface?.name}">${esc(s.name)} <span class="muted">${s.kind === "app" ? "app" : "page"}</span></button>`)
    .join("");
  for (const b of $("surfaces").querySelectorAll("button")) b.onclick = () => selectSurface(surfaces.find((s) => s.name === b.dataset.name));
}

function selectSurface(s) {
  surface = s;
  renderSurfaces();
  showHeader();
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
  const steps = spec.tests?.[shown]?.steps ?? [];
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

// Picks: from the editor's "Pick on the page", or Pick element.
let pickFor = null; // { resolve } while the editor waits for a locator.
const showPickWaiting = (on) => $("pick").setAttribute("aria-pressed", String(on));
const requestPick = async () => {
  if (mode === "inspect") {
    openPanel();
    return status("Click an element in the screenshot, or pick one from the list.");
  }
  showPickWaiting(true);
  try {
    await api("/api/pick", {});
  } catch (err) {
    showPickWaiting(false);
    throw err;
  }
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
  showFooter();
});

// Set once the save lands: the server closes, so polling and saving stop.
let saved = false;
let treeTimer;
let noticeId = 0;
const events = [];
async function poll() {
  if (saved) return;
  try {
    // Fetch only the new events; convert them all, since typing can span polls.
    const state = await api(`/api/state?since=${events.length}`);
    events.push(...state.events);
    canRun = !!state.run;
    if (state.mode === "inspect" && mode !== "inspect") {
      mode = "inspect";
      $("surfaceBox").hidden = false;
      openPanel();
      // Start from what the session kept, such as the `--app` surface's `startSurface`.
      if (!state.opened) {
        // The reply carries the run state beside the spec; the spec alone goes in the editor.
        const { test: _test, next: _next, breakpoints: _breakpoints, results: _results, ...spec } = await inspect({ op: "steps" });
        editor.spec = spec;
      }
    }
    // `--input` (ADR 01284): the spec opens on its chosen test, or on "Which test?".
    if (state.opened && !opened) loadOpened(state.opened);
    // A test built from scratch runs too, wherever steps can run.
    else if (!opened && !control && (canRun || mode === "inspect")) newControl();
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
    // Which tab is recorded, said once as it changes (ADR 01289).
    if (state.notice && state.notice.id !== noticeId) {
      noticeId = state.notice.id;
      status(state.notice.text);
    }
    // Recorded steps go to the insertion point; they already happened on the page.
    if (!choosing) {
      const steps = eventsToSteps(events);
      while (added < steps.length - 1) editor.addStep(steps[added++], shown, { open: false, ran: true });
      pending = steps.length > added ? steps[steps.length - 1] : null;
    }
    // A recorded step means the app's screen changed: once events settle, read it again.
    if (mode === "inspect" && state.events.length) {
      clearTimeout(treeTimer);
      treeTimer = setTimeout(refresh, 1000);
    }
    if (state.pick && state.pick.id !== lastPick) {
      lastPick = state.pick.id;
      onPick(state.pick.element);
    }
    recording = state.recording;
    showHeader();
    showStatus();
    showFooter();
    renderFoot();
  } catch (err) {
    if (err.stopped && !saved) {
      recording = false;
      showHeader();
      return status(err.message);
    }
    if (!saved) status(err.message, true);
  }
  if (!saved) setTimeout(poll, 500);
}

// The element panel (ADR 01283).
let panelOpen = false;
let element = null;
let locator = null;
let locators = []; // The picked element's suggestions, best first.
let target = null;
let waitingForTarget = false;
let chosen = null;

// How each locator kind reads, for browser pages and app surfaces.
const KINDS = {
  testId: "Test ID", id: "ID", text: "Text", aria: "Label", name: "Field name", class: "Class", css: "CSS",
  elementId: "ID", elementText: "Text", elementAria: "Label", accessibilityId: "Accessibility ID", xpath: "XPath",
};
// The common actions, as chips. Every other action is under More actions.
const CHIPS = [
  ["click", "Click"],
  ["find", "Check it's on the page"],
  ["findText", "Check its text"],
  ["screenshot", "Screenshot it"],
  ["outline", "Highlight"],
  ["type", "Type"],
];
const nameOf = (action) => CHIPS.find(([id]) => id === action.id)?.[1] || action.title;

function openPanel() {
  panelOpen = true;
  render();
}
function closePanel() {
  panelOpen = false;
  element = locator = target = chosen = null;
  waitingForTarget = false;
  showPickWaiting(false);
  picker.close();
  editedFrom = null;
  render();
}
$("closePanel").onclick = closePanel;
$("pickAgain").onclick = () => requestPick().catch((err) => status(err.message, true));
document.addEventListener("keydown", (e) => {
  // Escape in the picker closes the picker only.
  if (e.key === "Escape" && !picker.isOpen && (panelOpen || $("pick").getAttribute("aria-pressed") === "true")) closePanel();
});

function onPick(picked) {
  status("");
  showPickWaiting(false);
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
    chosen = null;
  }
  panelOpen = true;
  render();
}

$("pick").onclick = () => requestPick().catch((err) => status(err.message, true));

const groupsNow = () => actionsFor(element, locator, { url, target: target || undefined, surface: surface?.kind });
const actionNamed = (groups, id) => groups.flatMap((g) => g.actions).find((a) => a.id === id);

function render() {
  $("panel").hidden = !panelOpen;
  document.body.classList.toggle("panel-open", panelOpen);
  $("element").innerHTML = element
    ? `${element.text ? `“${esc(element.text.slice(0, 60))}” ` : ""}<code>${esc(element.tag || element.role || "element")}</code>` +
      // Inside an iframe (ADR 01289): the innermost frame. Its steps carry the whole `frame`.
      (element.frame ? ` · in <code>${esc([element.frame].flat().pop())}</code>` : "")
    : "";
  $("element").parentElement.hidden = !element;
  $("pickAgain").hidden = !element;
  $("ways").hidden = !element;
  if (element) {
    $("ways").innerHTML =
      `<legend class="label">Find it by</legend>` +
      locators
        .map((l, i) => {
          const value = Object.values(l.locator)[0];
          // ADR 01283 words the match count shorter than suggestUses does.
          const note = l.note.replace(/ Matches (\d+) elements, so Doc Detective uses the first\.$/, " $1 match; uses the first.");
          return `<label class="loc"><input type="radio" name="loc" value="${i}" ${JSON.stringify(l.locator) === JSON.stringify(locator) ? "checked" : ""}>
            <span class="way"><b>${esc(KINDS[l.kind] || l.kind)}</b> <code>${esc(typeof value === "string" ? value : JSON.stringify(value))}</code></span>
            <span class="rating ${esc(l.rating)}">${esc(l.rating)}</span>
            <span class="note">${esc(note)}</span></label>`;
        })
        .join("");
    $("ways").onchange = (e) => {
      locator = locators[Number(e.target.value)].locator;
      renderActions();
    };
  }
  renderActions();
}

function renderActions() {
  const groups = groupsNow();
  if (element && !chosen) {
    // A text field suggests typing into it; anything else, clicking it.
    chosen = ["type", "click", "find"].find((id) => actionNamed(groups, id)?.step) || null;
  }
  // Chips: the common actions that fit the element, then one chosen under More actions.
  const chips = element ? CHIPS.filter(([id]) => actionNamed(groups, id) && !actionNamed(groups, id).unavailable) : [];
  if (chosen && !chips.some(([id]) => id === chosen) && actionNamed(groups, chosen)) chips.push([chosen, actionNamed(groups, chosen).title]);
  $("chips").innerHTML =
    chips.map(([id, label]) => `<button class="chip" data-id="${id}" aria-pressed="${chosen === id}">${esc(label)}</button>`).join("") +
    `<button class="chip" id="moreActions" aria-haspopup="dialog">More actions…</button>`;
  for (const b of $("chips").querySelectorAll(".chip[data-id]")) b.onclick = () => choose(b.dataset.id);
  // More actions: the shared picker, with every action and variant, unfit ones disabled with their reason.
  $("moreActions").onclick = () =>
    picker.open({
      title: "More actions",
      groups: groups.map((g) => ({
        name: g.name,
        actions: g.actions.map((a) => ({ id: a.id, name: a.title, key: a.action, desc: a.unavailable || a.why, disabled: !!a.unavailable })),
      })),
      describe: (a) => `${a.name}: then try it, or add it.`,
      onGo: (a) => choose(a.id),
    });
  renderFoot(groups);
}

function choose(id) {
  chosen = id;
  renderActions();
}

// The step the choice adds, and the buttons that run or add it.
function renderFoot(groups = groupsNow()) {
  const action = chosen && actionNamed(groups, chosen);
  $("foot").hidden = !panelOpen || !action || !!action.unavailable;
  if ($("foot").hidden) return;
  const n = editor.insertionIndex(shown) + (pending ? 1 : 0) + 1;
  $("adds").textContent = `Adds step ${n}`;
  const running = mode === "inspect" || canRun;
  if (action.needs === "target") {
    $("json").textContent = "Pick the element to drop it on.";
    $("try").hidden = true;
    $("add").textContent = "Pick the drop target";
    $("add").onclick = () => {
      waitingForTarget = true;
      requestPick().catch((err) => status(err.message, true));
    };
    $("stepForm").hidden = true;
    return;
  }
  // The form starts over when the action or locator changes, not on every poll.
  const base = JSON.stringify(action.step);
  if (base !== editedFrom) {
    editedFrom = base;
    edited = { step: structuredClone(action.step), valid: true };
    $("stepForm").step = action.step;
    $("try").disabled = $("add").disabled = false;
  }
  $("stepForm").hidden = false;
  $("json").textContent = JSON.stringify(edited.step);
  $("try").hidden = !running;
  $("try").onclick = () => tryIt({ ...action, step: edited.step });
  $("add").textContent = running ? "Run and add" : "Add step";
  $("add").onclick = () => addIt({ ...action, step: edited.step });
}

// The step as edited in the panel's <dd-step-form>, and the suggested step it started from.
let edited = null;
let editedFrom = null;
$("stepForm").addEventListener("change", (e) => {
  edited = e.detail;
  $("json").textContent = JSON.stringify(edited.step);
  $("try").disabled = $("add").disabled = !edited.valid;
});
$("stepForm").addEventListener("pickrequest", (e) => {
  pickFor = e.detail;
  requestPick().catch((err) => status(err.message, true));
});

// Runs a step: on the page through `/api/run`, or on a surface through the
// session's `do`. `add: false` runs it without keeping it. `tryIt`: the step isn't in the
// test at all, so what it closes isn't closed on replay.
async function run(action, add, tryIt = false) {
  const step = onSurface(structuredClone(action.step));
  if (mode === "inspect") return inspect({ op: "do", step, test: shown, ...(add ? {} : { add: false }) });
  const result = await api("/api/run", { step, test: shown, ...(tryIt ? { tryIt: true } : {}) });
  if (!result.ok) throw Object.assign(new Error(result.message), { reason: result.reason });
  return result;
}

async function tryIt(action) {
  $("try").disabled = $("add").disabled = true;
  status(`Running: ${nameOf(action)}.`);
  try {
    await paused(() => run(action, false, true));
    status(`Ran: ${nameOf(action)}. It wasn't added.`);
  } catch (err) {
    status(err.message, true);
  } finally {
    $("try").disabled = $("add").disabled = false;
  }
  if (mode === "inspect") await refresh();
}

async function addIt(action) {
  const running = mode === "inspect" || canRun;
  $("try").disabled = $("add").disabled = true;
  if (running) status(`Running: ${nameOf(action)}.`);
  try {
    if (mode === "inspect") {
      const { index } = await paused(() => run(action, true));
      flushPending(); // A recorded step that came first stays first.
      const spec = await inspect({ op: "steps" });
      editor.addStep(spec.tests[0].steps[index], shown, { open: false, ran: true });
      syncSurfaceTags(spec.tests[0].steps);
    } else {
      if (running) await paused(() => run(action, true));
      flushPending();
      editor.addStep(structuredClone(action.step), shown, { open: false, ran: running });
    }
    status(`Added: ${nameOf(action)}.`);
    // On a page the panel closes back to the list; on an app it stays, to pick the next element.
    if (mode === "inspect") {
      element = locator = target = chosen = null;
      render();
    } else closePanel();
  } catch (err) {
    status(err.message, true);
    if (err.stopped) return; // The session is gone: keep "Recording stopped." showing.
  } finally {
    $("try").disabled = $("add").disabled = false;
  }
  // The step ran, or tried to, so the screen may have changed.
  if (mode === "inspect") await refresh();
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
showHeader();
showFooter();
showStatus();
poll();
