// The side panel's transport for the recorder page (ADR 01270): answers the
// page's API over extension messaging instead of the CLI's local server, and
// adds Start recording and Stop to the page header. Loads before host.js.
const send = (message) => chrome.runtime.sendMessage(message);
const activeTab = async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
const OUTPUT = "recording.spec.json";

const button = (label, cls, onclick) => {
  const b = document.createElement("button");
  b.className = cls;
  b.textContent = label;
  b.onclick = onclick;
  return b;
};
const startButton = button("Start recording", "plain", async () => {
  await send({ type: "dd-start", tabId: await activeTab() });
  location.reload(); // A new recording starts a new test.
});
const stopButton = button("Stop", "plain", () => send({ type: "dd-stop" }));
const header = document.querySelector("header");
header.insertBefore(startButton, document.getElementById("save"));
header.insertBefore(stopButton, document.getElementById("save"));

window.ddRecorderApi = async (path, body) => {
  switch (path) {
    case "/api/state": {
      const { tabId, events, pick } = await send({ type: "dd-get" });
      const recording = tabId !== null;
      startButton.disabled = recording;
      startButton.textContent = recording ? "Recording…" : "Start recording";
      stopButton.disabled = !recording;
      return { events, pick, output: OUTPUT, recording };
    }
    case "/api/pick":
      await send({ type: "dd-pick", tabId: await activeTab() });
      return {};
    case "/api/draft":
      return {};
    case "/api/save": {
      const url = URL.createObjectURL(new Blob([JSON.stringify(body, null, 2)], { type: "application/json" }));
      const a = Object.assign(document.createElement("a"), { href: url, download: OUTPUT });
      a.click();
      URL.revokeObjectURL(url);
      return { output: OUTPUT };
    }
    default:
      throw new Error("Couldn't find that API.");
  }
};
