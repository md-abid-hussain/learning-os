import { z } from "zod";

/** The most page text the extension keeps for one capture. The inbox lives in `chrome.storage.local` (10 MB), so each capture is capped. */
export const MAX_CAPTURE_CHARS = 120_000;
/** The most captures held at once; the oldest is dropped when a new one arrives. */
export const MAX_INBOX = 25;

/** What the injected extractor returns. It runs in the page, so its answer is untrusted and checked here. */
export const ExtractedPageSchema = z.object({
  url: z.string().max(2000),
  title: z.string().max(500),
  text: z.string().max(MAX_CAPTURE_CHARS * 2),
  headings: z.array(z.string().max(300)).max(200),
});
export type ExtractedPage = z.infer<typeof ExtractedPageSchema>;

/** One captured page, as held in the inbox. */
export interface Capture {
  id: string;
  url: string;
  title: string;
  /** Paragraphs separated by a blank line. */
  text: string;
  headings: string[];
  capturedAt: number;
  /** Set when the app has pulled it into the Library. The capture stays here so the panel can still search it. */
  handedOffAt?: number;
}

export type CaptureMeta = Pick<Capture, "id" | "url" | "title" | "capturedAt"> & { chars: number };

/** Messages the web app may send to the extension (`externally_connectable`). */
export const ExternalMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("inbox.list") }),
  z.object({ type: z.literal("inbox.get"), id: z.string().min(1).max(80) }),
  z.object({ type: z.literal("inbox.ack"), id: z.string().min(1).max(80) }),
  /** Saved passages the app has not put in Notes yet, each with its note body. */
  z.object({ type: z.literal("saved.list") }),
  z.object({ type: z.literal("saved.ack"), id: z.string().min(1).max(80) }),
]);

/** True for the messages that read or acknowledge saved passages (the rest are the inbox's). */
export const isSavedMessage = (raw: unknown): boolean => {
  const type = typeof raw === "object" && raw !== null ? (raw as { type?: unknown }).type : undefined;
  return type === "saved.list" || type === "saved.ack";
};

export type ExternalReply =
  | { ok: true; items: CaptureMeta[] }
  | { ok: true; capture: Pick<Capture, "id" | "url" | "title" | "text" | "capturedAt"> }
  | { ok: true }
  | { ok: false; error: "bad-request" | "not-found" };
