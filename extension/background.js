// Holds the recording (which tab, which events) in session storage, so it
// survives page loads and service-worker restarts.
const get = async () =>
  (await chrome.storage.session.get({ tabId: null, events: [], draft: null }));

// Events can arrive faster than storage writes finish; apply them in order.
// A failed write (quota, storage unavailable) rejects for its own request,
// which answers with an error, while the queue's tail recovers so later
// requests still run.
let queue = Promise.resolve();
const update = (fn) => {
  const op = queue.then(async () => chrome.storage.session.set(fn(await get())));
  queue = op.catch((error) => console.error("[doc-detective] Couldn't save the recording state.", error));
  return op;
};

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  (async () => {
    switch (message.type) {
      case "dd-status": {
        // After pending writes, so a page loading during Stop sees it stopped.
        await queue;
        const state = await get();
        return { recordingThisTab: state.tabId !== null && state.tabId === sender.tab?.id };
      }
      case "dd-event":
        // Check the owner against the state the append writes to: a Start for
        // another tab may have landed since this message arrived.
        await update((s) => (s.tabId === sender.tab?.id ? { events: [...s.events, message.event] } : {}));
        return;
      case "dd-start": {
        // Set first, so the page's first event (its navigate) is kept.
        // The draft stays until the page confirms, so no failure can lose it.
        let previous = [];
        await update((s) => ((previous = s.events), { tabId: message.tabId, events: [] }));
        // A tab opened before the extension loaded has no content script.
        const ok = await chrome.tabs
          .sendMessage(message.tabId, { type: "dd-start" })
          .then((r) => Boolean(r && r.ok), () => false);
        if (ok) {
          try {
            await update(() => ({ draft: null })); // The last recording's edits go with it.
            return {};
          } catch (error) {
            // Undo the start, capture included, and report the storage error.
            await chrome.tabs.sendMessage(message.tabId, { type: "dd-stop" }).catch(() => {});
            await update(() => ({ tabId: null, events: previous }));
            throw error;
          }
        }
        // Put the last recording back; its draft was never touched.
        await update(() => ({ tabId: null, events: previous }));
        return { error: "Couldn't start recording on this page. Reload the page, then click Start recording again." };
      }
      case "dd-stop": {
        const state = await get();
        if (state.tabId !== null)
          await chrome.tabs.sendMessage(state.tabId, { type: "dd-stop" }).catch(() => {});
        await update(() => ({ tabId: null }));
        return;
      }
      case "dd-draft":
        // The popup's edited test, kept until the next Start.
        await update(() => ({ draft: message.draft }));
        return;
      case "dd-get":
        await queue;
        return await get();
    }
  })().then(reply, () => reply({ error: "Couldn't read or save the recording." }));
  return true; // Reply asynchronously.
});
