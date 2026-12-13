// Holds the recording (which tab, which events) and the last picked element
// in session storage, so they survive page loads and service-worker restarts.
const get = async () =>
  (await chrome.storage.session.get({ tabId: null, events: [], pick: null }));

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

// The toolbar button opens the recorder page in the side panel (Chrome) or
// the sidebar (Firefox).
if (chrome.sidePanel) chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
else if (typeof browser !== "undefined") chrome.action.onClicked.addListener(() => browser.sidebarAction.toggle());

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
        // A pick counts only from the tab it was asked of.
        if (message.event.type === "pick")
          await update((s) => (s.pickTab === sender.tab?.id ? { pick: { id: (s.pick?.id || 0) + 1, element: message.event.element } } : {}));
        // Check the owner against the state the append writes to: a Start for
        // another tab may have landed since this message arrived.
        else await update((s) => (s.tabId === sender.tab?.id ? { events: [...s.events, message.event] } : {}));
        return;
      case "dd-start": {
        // Set first, so the page's first event (its navigate) is kept.
        let previous = [];
        await update((s) => ((previous = s.events || []), { tabId: message.tabId, events: [], pick: null }));
        // A tab opened before the extension loaded has no content script.
        const ok = await chrome.tabs
          .sendMessage(message.tabId, { type: "dd-start" })
          .then((r) => Boolean(r && r.ok), () => false);
        if (ok) return {};
        // Put the last recording back, unless a later Start has taken over.
        await update((s) => (s.tabId === message.tabId ? { tabId: null, events: previous } : {}));
        return { error: "Couldn't start recording on this page. Reload the page, then click Start recording again." };
      }
      case "dd-stop": {
        // After pending writes, so a Start still being saved is stopped too.
        await queue;
        const state = await get();
        if (state.tabId !== null)
          await chrome.tabs.sendMessage(state.tabId, { type: "dd-stop" }).catch(() => {});
        await update(() => ({ tabId: null }));
        return;
      }
      case "dd-pick": {
        // Pick in the tab being recorded, or else the panel's active tab.
        await queue;
        const pickTab = (await get()).tabId ?? message.tabId;
        await update(() => ({ pickTab }));
        await chrome.tabs.sendMessage(pickTab, { type: "dd-pick" }).catch(() => {});
        return;
      }
      case "dd-get":
        await queue;
        return await get();
    }
  })().then(reply, () => reply({ error: "Couldn't read or save the recording." }));
  return true; // Reply asynchronously.
});
