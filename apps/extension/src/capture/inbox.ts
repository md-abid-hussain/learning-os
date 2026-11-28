import { ExternalMessageSchema, MAX_CAPTURE_CHARS, MAX_INBOX, type Capture, type CaptureMeta, type ExtractedPage, type ExternalReply } from "./types";

/** Whitespace collapsed inside a paragraph, paragraphs kept apart, cut to the limit on a paragraph end when it can be. */
export function cleanText(raw: string): string {
  const paragraphs = raw
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  let out = "";
  for (const p of paragraphs) {
    const next = out ? `${out}\n\n${p}` : p;
    if (next.length > MAX_CAPTURE_CHARS) return out || p.slice(0, MAX_CAPTURE_CHARS);
    out = next;
  }
  return out;
}

/** Only http and https pages can be captured; anything else (chrome:, file:, data:) is refused before it is read. */
export function isCapturableUrl(url: string | undefined): url is string {
  return !!url && /^https?:\/\//i.test(url);
}

export function toCapture(page: ExtractedPage, id: string, at: number): Capture | null {
  const text = cleanText(page.text);
  if (!text || !isCapturableUrl(page.url)) return null;
  const title = page.title.replace(/\s+/g, " ").trim().slice(0, 200) || new URL(page.url).hostname;
  return { id, url: page.url, title, text, headings: page.headings.map((h) => h.trim()).filter(Boolean).slice(0, 60), capturedAt: at };
}

/** Newest first. A page captured again replaces its earlier capture (same address); the oldest go when the inbox is full. */
export function addCapture(list: readonly Capture[], capture: Capture): Capture[] {
  return [capture, ...list.filter((c) => c.url !== capture.url && c.id !== capture.id)].slice(0, MAX_INBOX);
}

export const markHandedOff = (list: readonly Capture[], id: string, at: number): Capture[] => list.map((c) => (c.id === id && c.handedOffAt === undefined ? { ...c, handedOffAt: at } : c));

export const removeCapture = (list: readonly Capture[], id: string): Capture[] => list.filter((c) => c.id !== id);

export const toMeta = (c: Capture): CaptureMeta => ({ id: c.id, url: c.url, title: c.title, capturedAt: c.capturedAt, chars: c.text.length });

/** The pure core of what the app may ask (`inbox.list`, `inbox.get`, `inbox.ack`). Returns the reply and the inbox after it. */
export function answerExternal(raw: unknown, inbox: readonly Capture[], now: number): { reply: ExternalReply; inbox: Capture[] } {
  const parsed = ExternalMessageSchema.safeParse(raw);
  if (!parsed.success) return { reply: { ok: false, error: "bad-request" }, inbox: [...inbox] };
  const message = parsed.data;
  if (message.type === "saved.list" || message.type === "saved.ack") return { reply: { ok: false, error: "bad-request" }, inbox: [...inbox] };
  if (message.type === "inbox.list") return { reply: { ok: true, items: inbox.filter((c) => c.handedOffAt === undefined).map(toMeta) }, inbox: [...inbox] };
  const found = inbox.find((c) => c.id === message.id);
  if (!found) return { reply: { ok: false, error: "not-found" }, inbox: [...inbox] };
  if (message.type === "inbox.get") return { reply: { ok: true, capture: { id: found.id, url: found.url, title: found.title, text: found.text, capturedAt: found.capturedAt } }, inbox: [...inbox] };
  return { reply: { ok: true }, inbox: markHandedOff(inbox, message.id, now) };
}

// ----------------------------------------------------------------------------------------------------- storage

export const INBOX_KEY = "inbox";
export const SEEN_SITES_KEY = "seenSites";

export async function loadInbox(): Promise<Capture[]> {
  const stored = await chrome.storage.local.get(INBOX_KEY);
  return Array.isArray(stored[INBOX_KEY]) ? (stored[INBOX_KEY] as Capture[]) : [];
}

/**
 * Read, change, write in one place. The panel and the service worker can both write, so every change goes through this and
 * runs one at a time (a Web Lock) instead of overwriting each other.
 */
export async function updateInbox(change: (list: Capture[]) => Capture[]): Promise<Capture[]> {
  return navigator.locks.request("learning-os-inbox", async () => {
    const next = change(await loadInbox());
    await chrome.storage.local.set({ [INBOX_KEY]: next });
    return next;
  });
}

async function seenSites(): Promise<string[]> {
  const stored = await chrome.storage.local.get(SEEN_SITES_KEY);
  return Array.isArray(stored[SEEN_SITES_KEY]) ? (stored[SEEN_SITES_KEY] as string[]) : [];
}

/** True the first time a site is captured, so the panel can show its one-line reminder once per site. */
export async function isNewSite(url: string): Promise<boolean> {
  try {
    return !(await seenSites()).includes(new URL(url).origin);
  } catch {
    return true;
  }
}

export async function rememberSite(url: string): Promise<void> {
  const origin = new URL(url).origin;
  const seen = await seenSites();
  if (!seen.includes(origin)) await chrome.storage.local.set({ [SEEN_SITES_KEY]: [...seen, origin].slice(-500) });
}
