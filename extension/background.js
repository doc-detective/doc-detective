// Holds the recording (which tab, which events) in session storage, so it
// survives page loads and service-worker restarts.
const get = async () =>
  (await chrome.storage.session.get({ tabId: null, events: [] }));

// Events can arrive faster than storage writes finish; apply them in order.
// A failed write (quota, storage unavailable) drops that update only, so the
// queue keeps going.
let queue = Promise.resolve();
const update = (fn) =>
  (queue = queue
    .then(async () => chrome.storage.session.set(fn(await get())))
    .catch((error) => console.error("[doc-detective] Couldn't save the recording state.", error)));

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  (async () => {
    const state = await get();
    switch (message.type) {
      case "dd-status":
        return { recordingThisTab: state.tabId !== null && state.tabId === sender.tab?.id };
      case "dd-event":
        if (state.tabId === sender.tab?.id) await update((s) => ({ events: [...s.events, message.event] }));
        return;
      case "dd-start":
        await update(() => ({ tabId: message.tabId, events: [] }));
        await chrome.tabs.sendMessage(message.tabId, { type: "dd-start" }).catch(() => {});
        return;
      case "dd-stop":
        if (state.tabId !== null)
          await chrome.tabs.sendMessage(state.tabId, { type: "dd-stop" }).catch(() => {});
        await update(() => ({ tabId: null }));
        return;
      case "dd-get":
        await queue;
        return await get();
    }
  })().then(reply);
  return true; // Reply asynchronously.
});
