/**
 * What the side panel says when a model call failed: plain words, never the service's own text (codes, addresses, key names).
 * The same cut as the app's `friendlyError` / `isCloudRefusal`; the extension is built apart from the app, so it keeps its own.
 */
const CLOUD_OUT_OF_REACH = /error fetching from|api key|api_key_invalid|appcheck|app check|stayed busy|asked to slow down|high demand|overloaded|unavailable|\b(401|403|429|500|502|503|504)\b|quota|rate limit|permission|network|fetch failed|failed to fetch|offline/i;

export const isCloudOutOfReach = (message: string): boolean => CLOUD_OUT_OF_REACH.test(message) && !(/too many states|schema/i.test(message) && /400/.test(message));

export function plainError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (isCloudOutOfReach(message)) return "The cloud isn't reachable right now. The page text stays on this device. Try again in a moment.";
  const plain = message.replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim();
  return plain && plain.length <= 140 ? plain : "That did not work. Try again.";
}
