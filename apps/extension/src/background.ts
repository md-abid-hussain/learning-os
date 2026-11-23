import { MENU, PENDING_KEY, actionForMenu, toPending } from "./request";

/**
 * The service worker only turns a click on the context menu into a request and opens the side panel. It keeps no state in
 * variables (it is stopped after about 30 seconds idle): the request travels through `chrome.storage.session`.
 */
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    for (const item of Object.values(MENU)) {
      chrome.contextMenus.create({ id: item.id, title: item.title, contexts: ["selection"] });
    }
  });
  // The toolbar button opens the panel too (the panel then says to highlight some text).
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const action = actionForMenu(info.menuItemId);
  if (!action) return;
  // Opening the panel needs the click's user gesture, so it is the first call and nothing is awaited before it.
  if (tab?.windowId !== undefined) void chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => undefined);
  const pending = toPending(action, info.selectionText, { url: info.pageUrl ?? tab?.url, title: tab?.title });
  if (pending) void chrome.storage.session.set({ [PENDING_KEY]: pending });
});
