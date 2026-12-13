// Holds the recording (which tab, which events) and the last picked element
// in session storage, so they survive page loads and service-worker restarts.
// `tabs` are the tabs the recorded tab opened, followed in the order they
// opened (ADR 01289). An event from one carries `tab`, its index after the
// recorded tab's 0, which eventsToSteps turns into the step's `surface`.
const get = async () =>
  (await chrome.storage.session.get({ tabId: null, tabs: [], events: [], pick: null }));
// 0 for the recorded tab, 1… for followed ones, -1 for any other.
const tabIndex = (s, id) => {
  if (s.tabId === null || id == null) return -1;
  return id === s.tabId ? 0 : (s.tabs || []).indexOf(id) + 1 || -1;
};

// Follow a tab the recorded tab, or a followed one, opens: a link with
// `target="_blank"` or `window.open`. A tab opened from the browser's own UI
// has no opener and isn't followed. Its content script asks dd-status when it
// loads, after this write, and starts recording.
chrome.tabs.onCreated.addListener((tab) =>
  update((s) => (tabIndex(s, tab.openerTabId) >= 0 ? { tabs: [...(s.tabs || []), tab.id] } : {})).catch(() => {})
);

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
        return { recordingThisTab: tabIndex(state, sender.tab?.id) >= 0 };
      }
      case "dd-event":
        // A pick counts only from the tab it was asked of.
        if (message.event.type === "pick")
          await update((s) => (s.pickTab === sender.tab?.id ? { pick: { id: (s.pick?.id || 0) + 1, element: message.event.element } } : {}));
        // Check the owner against the state the append writes to: a Start for
        // another tab may have landed since this message arrived.
        else
          await update((s) => {
            const tab = tabIndex(s, sender.tab?.id);
            if (tab < 0) return {};
            return { events: [...s.events, tab ? { ...message.event, tab } : message.event] };
          });
        return;
      case "dd-start": {
        // Set first, so the page's first event (its navigate) is kept.
        let previous = [];
        await update((s) => ((previous = s.events || []), { tabId: message.tabId, tabs: [], events: [], pick: null }));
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
          for (const id of [state.tabId, ...(state.tabs || [])])
            await chrome.tabs.sendMessage(id, { type: "dd-stop" }).catch(() => {});
        await update(() => ({ tabId: null, tabs: [] }));
        return;
      }
      case "dd-pick": {
        // Pick in the panel's active tab when it's recorded or followed, else
        // in the tab being recorded, else in the active tab.
        await queue;
        const state = await get();
        const pickTab = tabIndex(state, message.tabId) >= 0 ? message.tabId : state.tabId ?? message.tabId;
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
