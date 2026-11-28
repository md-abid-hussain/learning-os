import { classifyCloudError, isAbortError, KernelError, type GroundingSource, type Task } from "@learning-os/kernel";
import { runTask } from "@/kernel/runtime";

/**
 * The study agent's two web tools, each its own Kernel call on the fast cloud model (plan 3.3, D6): Google Search grounding
 * and URL context do not need to share a request with function calling, so they work whatever the agent model supports.
 * If the fast model refuses the tool, the call is made once more on the usual tools model.
 */

type Done = Extract<Awaited<ReturnType<typeof runTask>>, { status: "done" }>;

async function runCloud(task: Task): Promise<Done> {
  const attempt = async (fast: boolean) => {
    const result = await runTask({ ...task, queueIfOffline: false, urgency: "interactive", ...(fast ? { cloudTier: "fast" as const } : {}) });
    if (result.status !== "done") throw new Error("Not online.");
    return result;
  };
  try {
    return await attempt(true);
  } catch (error) {
    if (isAbortError(error) || task.signal?.aborted) throw error;
    // Only a refusal of the request itself (the fast model does not take this tool) is worth a second model. A rate limit,
    // quota, sign-in or network failure would fail the same way there, and would only double the calls.
    if (classifyCloudError(error) !== "other" || error instanceof KernelError) throw error;
    return attempt(false);
  }
}

export interface WebSearchResult {
  answer: string;
  sources: GroundingSource[];
  /** Google's Search suggestions markup: it must be shown with any answer that used these results. */
  searchEntryPoint?: string;
}

export async function searchWeb(query: string, signal?: AbortSignal): Promise<WebSearchResult> {
  const result = await runCloud({
    kind: "web.search",
    searchGrounding: true,
    signal,
    system:
      "You search the web for a study assistant. Report what current, reliable sources say: names, versions, dates, numbers and steps. Be specific and factual. Do not invent anything; if sources disagree, say so.",
    parts: [{ type: "text", text: `Search: ${query.slice(0, 300)}\n\nToday is ${new Date().toDateString()}. Write a factual summary of what the sources say, in short paragraphs or bullets.` }],
  });
  const sources = (result.groundingSources ?? []).filter((s) => /^https?:\/\//i.test(s.uri)).slice(0, 10);
  return { answer: result.text.trim().slice(0, 6000), sources, ...(result.searchEntryPoint ? { searchEntryPoint: result.searchEntryPoint } : {}) };
}

/** What a page reader says when it was refused or the page needs a sign-in. */
const UNREADABLE = /COULD NOT READ|^I (could not|couldn't|was not able to|was unable to|am unable to|cannot|can't) (open|read|access|browse|retrieve|fetch|load)/i;

/** The instruction for a complete, section-by-section digest: a word-for-word copy is blocked as RECITATION, so the model writes it in its own words. */
export const PAGE_DIGEST_RULES =
  "Write a complete, section-by-section digest of the page in your own words. Use the page's own headings, in order, as Markdown headings (##), and cover every section. Under each, keep every definition, name, number, date, version, step and example it gives. Leave out navigation, ads, cookie banners and comments. Add nothing the page does not say. Do not copy sentences word for word. This is not a summary: a long article needs a long digest (often 600 to 2,000 words), never one paragraph for the whole page.";

/** A digest this short for a page that is not tiny is a summary, not a digest: it is read once more. */
export const THIN_DIGEST_CHARS = 1500;

export interface PageRead {
  title: string;
  text: string;
}

/** Read a page with URL context. Throws a plain-words error when the page could not be read. */
export async function readPage(url: string, signal?: AbortSignal, focus?: string): Promise<PageRead> {
  const result = await runCloud({
    kind: "web.fetch",
    urlContext: true,
    signal,
    system: "You read web pages for a student. Be faithful to the page.",
    parts: [{ type: "text", text: `Read this page: ${url}\n\nFirst line: the page title. Then: ${PAGE_DIGEST_RULES}${focus ? `\nGive the most detail to: ${focus.slice(0, 200)}.` : ""}\nIf you cannot open the page, say exactly: COULD NOT READ.` }],
  });
  const text = result.text.trim();
  if (text.length < 40 || (text.length < 600 && UNREADABLE.test(text)) || /^COULD NOT READ/i.test(text)) throw new Error("That page could not be read (it may need a sign-in, or it refused the reader).");
  const [first = "", ...rest] = text.split("\n");
  return { title: first.replace(/^#+\s*/, "").trim().slice(0, 200) || hostTitle(url), text: rest.join("\n").trim() || text };
}

const hostTitle = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return url.slice(0, 60);
  }
};

/** Split text into parts of about `size` characters on paragraph breaks, for a tool that reads a long text part by part. */
export function partsOf(text: string, size = 8000): string[] {
  const parts: string[] = [];
  let current = "";
  const pieces = text.split(/\n(?=\s*\n)|\n(?=#)/).flatMap((para) => (para.length <= size ? [para] : Array.from({ length: Math.ceil(para.length / size) }, (_, i) => para.slice(i * size, (i + 1) * size))));
  for (const para of pieces) {
    if (current && current.length + para.length > size) {
      parts.push(current.trim());
      current = "";
    }
    current += `${para}\n`;
  }
  if (current.trim()) parts.push(current.trim());
  return parts.length ? parts : [""];
}
