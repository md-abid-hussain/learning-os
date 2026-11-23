/** What the learner asked for on a highlighted passage. The service worker writes it, the side panel reads it. */
export type Action = "explain" | "quiz" | "save";

export interface PendingRequest {
  action: Action;
  /** The highlighted text, cut to what the panel will use. */
  text: string;
  /** The page it came from. */
  url: string;
  title: string;
  /** Changes on every request, so asking for the same passage twice still re-runs it. */
  at: number;
}

export const PENDING_KEY = "pending";
/** The most highlighted text the extension keeps and sends to a model. */
export const MAX_SELECTION_CHARS = 3_200;

export const MENU = {
  explain: { id: "explain-selection", title: "Explain this" },
  quiz: { id: "quiz-selection", title: "Quiz me on this" },
  save: { id: "save-selection", title: "Save to library" },
} as const;

const BY_MENU_ID = new Map<string, Action>(Object.entries(MENU).map(([action, item]) => [item.id, action as Action]));

export function actionForMenu(menuItemId: string | number): Action | null {
  return BY_MENU_ID.get(String(menuItemId)) ?? null;
}

/** Collapse runs of whitespace and cut to the limit, so a whole page selected by accident cannot flood a prompt. */
export function cleanSelection(raw: string | undefined): string {
  const text = (raw ?? "").replace(/\s+/g, " ").trim();
  return text.length <= MAX_SELECTION_CHARS ? text : `${text.slice(0, MAX_SELECTION_CHARS).trimEnd()}…`;
}

export function toPending(action: Action, selection: string | undefined, page: { url?: string; title?: string }, at = Date.now()): PendingRequest | null {
  const text = cleanSelection(selection);
  if (!text) return null;
  return { action, text, url: page.url ?? "", title: (page.title ?? "").trim(), at };
}
