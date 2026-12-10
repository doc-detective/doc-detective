// Installs the shared recorder in pages of the tab being recorded and sends
// each event to the background worker.
const start = () =>
  installRecorder((event) => chrome.runtime.sendMessage({ type: "dd-event", event }));

chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  if (message.type === "dd-start") {
    start();
    reply({ ok: true }); // Tells the worker this page is listening.
  }
  if (message.type === "dd-stop" && window.__ddRecorder) window.__ddRecorder.stop();
});

// A new page in a tab that's recording keeps recording.
chrome.runtime.sendMessage({ type: "dd-status" }).then((status) => {
  if (status && status.recordingThisTab) start();
});
