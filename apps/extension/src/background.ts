import { isAllowedSender } from "./origins";
import { answerExternal, updateInbox } from "./capture/inbox";
import { captureTab } from "./capture/tab";
import { isSavedMessage } from "./capture/types";
import { answerSaved, updateSaved } from "./saved";
import { MENU, PENDING_KEY, actionForMenu, toPending } from "./request";
import { openFromToolbar } from "./toolbar";

const CAPTURE_MENU = "capture-page";

// The toolbar button is handled below, not by Chrome opening the panel by itself: Chrome gives the extension the tab
// (activeTab) only for a click the extension handles. Set on every start too, so an installed copy that had the old
// behaviour switches without a reinstall.
const takeToolbarClicks = () => void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => undefined);
takeToolbarClicks();

chrome.action.onClicked.addListener((tab) => openFromToolbar(tab, { sidePanel: chrome.sidePanel, session: chrome.storage.session }));

/**
 * The service worker only turns a click on the context menu into a request and opens the side panel. It keeps no state in
 * variables (it is stopped after about 30 seconds idle): the request travels through `chrome.storage.session`.
 */
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    for (const item of Object.values(MENU)) {
      chrome.contextMenus.create({ id: item.id, title: item.title, contexts: ["selection"] });
    }
    chrome.contextMenus.create({ id: CAPTURE_MENU, title: "Capture this page", contexts: ["page"] });
  });
  takeToolbarClicks();
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === CAPTURE_MENU) {
    // The click gives the extension this one tab (activeTab), so the page is read now and nowhere else.
    if (tab?.windowId !== undefined) void chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => undefined);
    if (tab) void captureTab(tab).catch(() => undefined);
    return;
  }
  const action = actionForMenu(info.menuItemId);
  if (!action) return;
  // Opening the panel needs the click's user gesture, so it is the first call and nothing is awaited before it.
  if (tab?.windowId !== undefined) void chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => undefined);
  const pending = toPending(action, info.selectionText, { url: info.pageUrl ?? tab?.url, title: tab?.title });
  if (pending) void chrome.storage.session.set({ [PENDING_KEY]: pending });
});

/**
 * The web app pulls captures from the inbox (`inbox.list`, `inbox.get`, `inbox.ack`) and saved passages into Notes
 * (`saved.list`, `saved.ack`). Only the origins in the manifest's
 * `externally_connectable` can reach this, and the message is checked before anything is read. Nothing is pushed out.
 */
chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
  // The manifest already limits who can connect; the sender is checked again against that same list before anything is read.
  if (!isAllowedSender(sender, chrome.runtime.getManifest().externally_connectable?.matches ?? [])) {
    sendResponse({ ok: false, error: "bad-request" });
    return false;
  }
  if (isSavedMessage(message)) {
    void updateSaved((list) => {
      const answer = answerSaved(message, list, Date.now());
      sendResponse(answer.reply);
      return answer.list;
    }).catch(() => sendResponse({ ok: false, error: "bad-request" }));
    return true;
  }
  void updateInbox((list) => {
    const { reply, inbox } = answerExternal(message, list, Date.now());
    sendResponse(reply);
    return inbox;
  }).catch(() => sendResponse({ ok: false, error: "bad-request" }));
  return true;
});
