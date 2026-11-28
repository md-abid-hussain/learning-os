import { LIMITS } from "@learning-os/schema";
import { z } from "zod";

/**
 * The Chrome extension's inbox, reached with `chrome.runtime.sendMessage` (the extension lists this app's address in its
 * `externally_connectable`). Nothing here talks to a server: pages the learner captured are pulled from their own browser.
 * The message shapes mirror `apps/extension/src/capture/types.ts`.
 */

/** The id the extension's pinned manifest key gives it. A build can set another with `VITE_EXTENSION_ID`. */
export const EXTENSION_ID: string = import.meta.env.VITE_EXTENSION_ID || "fjbdbeblmofcibbiiiohgihaacbecomn";

export type BridgeFailure = "no-extension" | "unreachable" | "not-found" | "bad-reply";

export class BridgeError extends Error {
  constructor(public readonly reason: BridgeFailure) {
    super(reason);
  }
}

export const BRIDGE_MESSAGES: Record<BridgeFailure, string> = {
  "no-extension": "Open this link in the Chrome where you captured the page, with the Learning OS extension on.",
  unreachable: "The Learning OS extension did not answer. Check that it is on, then try again.",
  "not-found": "That capture is no longer in the extension. Capture the page again.",
  "bad-reply": "The extension sent something unexpected, so nothing was added.",
};

export const CaptureMetaSchema = z.object({ id: z.string().min(1).max(80), url: z.string().max(2000), title: z.string().max(500), capturedAt: z.number(), chars: z.number() });
export type CaptureMeta = z.infer<typeof CaptureMetaSchema>;

export const CapturedPageSchema = z.object({ id: z.string().min(1).max(80), url: z.string().max(2000), title: z.string().max(500), text: z.string().max(500_000), capturedAt: z.number() });
export type CapturedPage = z.infer<typeof CapturedPageSchema>;

const ErrorReply = z.object({ ok: z.literal(false), error: z.string() });

interface ChromeRuntime {
  sendMessage?: (extensionId: string, message: unknown, callback: (reply: unknown) => void) => void;
  lastError?: { message?: string };
}

function send(message: unknown): Promise<unknown> {
  const runtime = (globalThis as { chrome?: { runtime?: ChromeRuntime } }).chrome?.runtime;
  if (!runtime?.sendMessage) return Promise.reject(new BridgeError("no-extension"));
  return new Promise((resolve, reject) => {
    try {
      runtime.sendMessage!(EXTENSION_ID, message, (reply) => {
        // Chrome reports "could not establish connection" here when the extension is not installed or does not allow this address.
        if (runtime.lastError) reject(new BridgeError("unreachable"));
        else resolve(reply);
      });
    } catch {
      reject(new BridgeError("unreachable"));
    }
  });
}

function parse<T>(schema: z.ZodType<T>, reply: unknown): T {
  const ok = schema.safeParse(reply);
  if (ok.success) return ok.data;
  const error = ErrorReply.safeParse(reply);
  throw new BridgeError(error.success && error.data.error === "not-found" ? "not-found" : "bad-reply");
}

/** Captures that nobody has pulled yet (metadata only). */
export async function inboxList(): Promise<CaptureMeta[]> {
  return parse(z.object({ ok: z.literal(true), items: z.array(CaptureMetaSchema).max(100) }), await send({ type: "inbox.list" })).items;
}

export async function inboxGet(id: string): Promise<CapturedPage> {
  return parse(z.object({ ok: z.literal(true), capture: CapturedPageSchema }), await send({ type: "inbox.get", id })).capture;
}

/** A passage saved in the extension ("Save to library"), with the note body the extension made for it. */
export const SavedItemSchema = z.object({ id: z.string().min(1).max(80), body: z.string().min(1).max(LIMITS.noteBody), url: z.string().max(2000), title: z.string().max(500), savedAt: z.number() });
export type SavedItem = z.infer<typeof SavedItemSchema>;

/** Saved passages the app has not put in Notes yet. */
export async function savedList(): Promise<SavedItem[]> {
  return parse(z.object({ ok: z.literal(true), saved: z.array(SavedItemSchema).max(200) }), await send({ type: "saved.list" })).saved;
}

/** Tells the extension the passage is in Notes, so it is not offered again. Best effort, like `inboxAck`: the note id is fixed, so a second pull never doubles it. */
export async function savedAck(id: string): Promise<void> {
  try {
    await send({ type: "saved.ack", id });
  } catch {
    // Offered again next time, and skipped then because the note is already there.
  }
}

/** Tells the extension the capture is in the Library now. Best effort: the capture is safe in the Library either way. */
export async function inboxAck(id: string): Promise<void> {
  try {
    await send({ type: "inbox.ack", id });
  } catch {
    // The page is already stored here; an unacknowledged capture only shows as "waiting" in the extension for a while longer.
  }
}
