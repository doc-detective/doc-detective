// The side panel's transport for the recorder page (ADR 01270): answers the
// page's API over extension messaging instead of the CLI's local server, and
// adds Start recording and Stop to the page header. Loads before host.js.
// Rejects with the worker's error reply, or when the worker can't be reached
// (the MV3 worker may be restarting).
const send = async (message) => {
  const reply = await chrome.runtime.sendMessage(message).catch(() => {
    throw new Error("Couldn't reach the recorder. Close the side panel and open it again.");
  });
  if (reply && reply.error) throw new Error(reply.error);
  return reply;
};
const showError = (err) => {
  const status = document.getElementById("status");
  status.textContent = err.message;
  status.classList.add("error");
};
const activeTab = async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
const OUTPUT = "recording.spec.json";

const button = (label, cls, onclick) => {
  const b = document.createElement("button");
  b.className = cls;
  b.textContent = label;
  b.onclick = onclick;
  return b;
};
// Side panels don't show confirm(), so a Start that would clear steps asks in
// the status line, and a second click goes ahead.
let clearAsked = false;
const startButton = button("Start recording", "plain", async () => {
  const steps = (document.querySelector("dd-test-editor")?.spec?.tests || []).flatMap((t) => t?.steps || []);
  if (steps.length && !clearAsked) {
    clearAsked = true;
    const status = document.getElementById("status");
    status.textContent = "Click Start recording again to clear the steps in the editor.";
    // The second click only counts soon after; a later Start asks again.
    setTimeout(() => {
      clearAsked = false;
      if (status.textContent.startsWith("Click Start recording again")) status.textContent = "";
    }, 5000);
    return;
  }
  clearAsked = false;
  try {
    await send({ type: "dd-start", tabId: await activeTab() });
  } catch (err) {
    return showError(err);
  }
  location.reload(); // A new recording starts a new test.
});
const stopButton = button("Stop", "plain", () => send({ type: "dd-stop" }).catch(showError));
const header = document.querySelector("header");
header.insertBefore(startButton, document.getElementById("save"));
header.insertBefore(stopButton, document.getElementById("save"));

window.ddRecorderApi = async (route, body) => {
  // Same shape as the CLI's server: `?since=<n>` returns only the newer events.
  const [path] = route.split("?");
  switch (path) {
    case "/api/state": {
      const { tabId, events, pick } = await send({ type: "dd-get" });
      const recording = tabId !== null;
      startButton.disabled = recording;
      startButton.textContent = recording ? "Recording…" : "Start recording";
      stopButton.disabled = !recording;
      const since = Number(/[?&]since=(\d+)/.exec(route)?.[1]) || 0;
      return { events: events.slice(since), total: events.length, pick, output: OUTPUT, recording };
    }
    case "/api/pick":
      await send({ type: "dd-pick", tabId: await activeTab() });
      return {};
    case "/api/draft":
      // Only the CLI keeps a draft, for saving with Enter in its terminal.
      // The side panel has no terminal, so Save is its only way to save.
      return {};
    case "/api/save": {
      const url = URL.createObjectURL(new Blob([JSON.stringify(body, null, 2)], { type: "application/json" }));
      const a = Object.assign(document.createElement("a"), { href: url, download: OUTPUT });
      a.click();
      // The download starts after the click returns, seconds later on a slow device.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      return { output: OUTPUT };
    }
    default:
      throw new Error("Couldn't find that API.");
  }
};
