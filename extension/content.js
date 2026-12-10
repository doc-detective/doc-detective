// Installs the shared recorder in pages of the tab being recorded and sends
// each event to the background worker.
const start = () =>
  installRecorder((event) => chrome.runtime.sendMessage({ type: "dd-event", event }));

chrome.runtime.onMessage.addListener((message) => {
  if (message.type === "dd-start") start();
  if (message.type === "dd-stop" && window.__ddRecorder) window.__ddRecorder.stop();
});

// A new page in a tab that's recording keeps recording.
chrome.runtime.sendMessage({ type: "dd-status" }).then((status) => {
  if (status && status.recordingThisTab) start();
});
