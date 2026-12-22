// Installs the shared recorder in pages of the tab being recorded and sends
// each event to the background worker. A pick outside a recording installs
// the recorder for that pick only.
// It runs in every frame (ADR 01289). An iframe's recorder hands its events to
// the top frame's, which adds their `frame`, so only the top frame sends them.
const forward = (event) => window.top === window && chrome.runtime.sendMessage({ type: "dd-event", event });
let pickOnly = false;

const start = () => {
  if (pickOnly && window.__ddRecorder) window.__ddRecorder.stop();
  pickOnly = false;
  installRecorder(forward);
};

const pick = () => {
  if (!window.__ddRecorder) {
    pickOnly = true;
    installRecorder((event) => {
      if (event.type !== "pick") return;
      forward(event);
      window.__ddRecorder.stop();
      pickOnly = false;
    });
  }
  window.__ddRecorder.pick();
};

chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  if (message.type === "dd-start") {
    start();
    reply({ ok: true }); // Tells the worker this page is listening.
  }
  if (message.type === "dd-pick") pick();
  if (message.type === "dd-stop" && window.__ddRecorder) window.__ddRecorder.stop();
});

// A new page in a tab that's recording keeps recording.
chrome.runtime.sendMessage({ type: "dd-status" }).then((status) => {
  if (status && status.recordingThisTab) start();
});
