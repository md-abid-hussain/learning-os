/** Where the service worker notes a click on the toolbar button, so an open panel looks at the tab again. */
export const TOOLBAR_KEY = "toolbar-click";

type Api = {
  sidePanel: { open: (options: { windowId: number }) => Promise<void> };
  session: { set: (items: Record<string, unknown>) => Promise<void> };
};

/**
 * The toolbar button. The service worker handles the click itself (the panel does not open on its own), because only a
 * handled click gives the extension this tab (`activeTab`): with that, "Capture this page" in the panel can read it.
 * Opening the panel needs the click's user gesture, so it is the first call and nothing is awaited before it.
 */
export function openFromToolbar(tab: Pick<chrome.tabs.Tab, "id" | "windowId">, api: Api, now = Date.now()): void {
  if (tab.windowId !== undefined) void api.sidePanel.open({ windowId: tab.windowId }).catch(() => undefined);
  void api.session.set({ [TOOLBAR_KEY]: { tabId: tab.id ?? null, at: now } }).catch(() => undefined);
}
