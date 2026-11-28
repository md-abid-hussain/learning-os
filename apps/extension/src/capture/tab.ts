import { samePage } from "./address";
import { extractPage, showPassage } from "./extract";
import { ExtractedPageSchema, type Capture } from "./types";
import { addCapture, isCapturableUrl, isNewSite, rememberSite, toCapture, updateInbox } from "./inbox";

export type CaptureFailure = "not-a-web-page" | "no-permission" | "empty";

export class CaptureError extends Error {
  constructor(public readonly reason: CaptureFailure) {
    super(reason);
  }
}

export const CAPTURE_MESSAGES: Record<CaptureFailure, string> = {
  "not-a-web-page": "Chrome's own pages (the new tab page, chrome:// pages, the Web Store) and local files cannot be read. Open a website and try again.",
  "no-permission": "Chrome only lets the extension read a page after you click its button on that tab. Click the toolbar button on the page, then try again.",
  empty: "No readable text was found on this page.",
};

export async function activeTab(): Promise<chrome.tabs.Tab | undefined> {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab;
}

/** Reads the page in the active tab (Chrome allows it after the learner clicked the extension there) and keeps it in the inbox. */
export async function captureTab(tab: chrome.tabs.Tab, id = crypto.randomUUID(), now = Date.now()): Promise<Capture> {
  if (tab.id === undefined) throw new CaptureError("not-a-web-page");
  // Chrome hides a tab's address until the learner clicks the extension on that tab: a missing address is a permission
  // to ask for, not a strange page.
  if (tab.url === undefined) throw new CaptureError("no-permission");
  if (!isCapturableUrl(tab.url)) throw new CaptureError("not-a-web-page");
  let result: unknown;
  try {
    result = (await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: extractPage }))[0]?.result;
  } catch {
    throw new CaptureError("no-permission");
  }
  const page = ExtractedPageSchema.safeParse(result);
  const capture = page.success ? toCapture(page.data, id, now) : null;
  if (!capture) throw new CaptureError("empty");
  await updateInbox((list) => addCapture(list, capture));
  await rememberSite(capture.url);
  return capture;
}

export { isNewSite };

/** Takes the learner to a passage of the page it came from. Returns false when that page is not the active tab or the passage is gone. */
export async function jumpToPassage(capture: Pick<Capture, "url">, snippet: string): Promise<"shown" | "not-found" | "wrong-tab" | "no-permission"> {
  const tab = await activeTab();
  if (tab?.id === undefined || !samePage(tab.url, capture.url)) return "wrong-tab";
  try {
    const [injected] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: showPassage, args: [snippet] });
    return injected?.result ? "shown" : "not-found";
  } catch {
    return "no-permission";
  }
}
