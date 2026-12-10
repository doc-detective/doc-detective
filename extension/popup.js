const $ = (id) => document.getElementById(id);
const send = (message) => chrome.runtime.sendMessage(message);

async function render() {
  // The MV3 worker may be restarting, which rejects the message.
  const state = await send({ type: "dd-get" }).catch(() => ({
    error: "Couldn't reach the recorder. Close this window and open it again.",
  }));
  if (state.error) {
    $("status").textContent = state.error;
    return;
  }
  const { tabId, events, draft } = state;
  $("status").textContent = tabId !== null ? `Recording… ${events.length} events` : "Not recording.";
  $("start").disabled = tabId !== null;
  $("stop").disabled = tabId === null;
  // Edits made while recording would be lost when Stop rebuilds the test.
  $("spec").readOnly = tabId !== null;
  const url = events.find((e) => e.type === "navigate")?.url || "";
  const spec = { tests: [{ description: `Recorded from ${url}`, steps: eventsToSteps(events) }] };
  // An edit saved after Stop survives closing the popup.
  $("spec").value = tabId === null && draft != null ? draft : JSON.stringify(spec, null, 2);
}

const UNSAVED = "Couldn't save your edit. Copy or download the test before closing.";
// Until an edit saves, every error shown keeps the unsaved-edit warning.
let unsaved = false;
const showError = (error) => ($("status").textContent = unsaved ? `${error} ${UNSAVED}` : error);
$("spec").oninput = async () => {
  const result = await send({ type: "dd-draft", draft: $("spec").value }).catch(() => ({ error: true }));
  if (result && result.error) {
    unsaved = true;
    $("status").textContent = UNSAVED;
  } else if (unsaved) {
    unsaved = false;
    $("status").textContent = "Not recording.";
  }
};

$("start").onclick = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const result = await send({ type: "dd-start", tabId: tab.id });
  if (result && result.error) {
    showError(result.error);
    return;
  }
  window.close(); // Get out of the way of the page.
};
$("stop").onclick = async () => {
  const result = await send({ type: "dd-stop" });
  if (result && result.error) {
    showError(result.error);
    return;
  }
  render();
};
$("download").onclick = () => {
  const url = URL.createObjectURL(new Blob([$("spec").value], { type: "application/json" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: "recording.spec.json" });
  a.click();
  URL.revokeObjectURL(url);
};
$("copy").onclick = () => navigator.clipboard.writeText($("spec").value);

render();
