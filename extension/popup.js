const $ = (id) => document.getElementById(id);
const send = (message) => chrome.runtime.sendMessage(message);

async function render() {
  const { tabId, events } = await send({ type: "dd-get" });
  $("status").textContent = tabId !== null ? `Recording… ${events.length} events` : "Not recording.";
  $("start").disabled = tabId !== null;
  $("stop").disabled = tabId === null;
  const url = events.find((e) => e.type === "navigate")?.url || "";
  const spec = { tests: [{ description: `Recorded from ${url}`, steps: eventsToSteps(events) }] };
  $("spec").value = JSON.stringify(spec, null, 2);
}

$("start").onclick = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  await send({ type: "dd-start", tabId: tab.id });
  window.close(); // Get out of the way of the page.
};
$("stop").onclick = async () => {
  await send({ type: "dd-stop" });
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
