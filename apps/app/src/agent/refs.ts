import type { AgentRef } from "@learning-os/schema";

/**
 * The labels one agent answer may cite. Tools hand out `P1, P2…` for the learner's own material and `W1, W2…` for web
 * pages, once per run, so a label in the answer can only name something a tool actually returned. A label the model made
 * up is dropped from the text and never becomes a chip.
 */
export class RefRegistry {
  private readonly byLabel = new Map<string, AgentRef>();
  private readonly byKey = new Map<string, string>();
  private p = 0;
  private w = 0;

  /** A passage of a library source or a unit. The same passage asked for twice keeps its first label. */
  passage(ref: { passageId: string; sourceId: string; title: string; quote: string }): string {
    const key = `p:${ref.passageId}`;
    const known = this.byKey.get(key);
    if (known) return known;
    const label = `P${++this.p}`;
    this.byKey.set(key, label);
    this.byLabel.set(label, { label, title: ref.title.slice(0, 200), sourceId: ref.sourceId.slice(0, 80), passageId: ref.passageId.slice(0, 120), quote: ref.quote.slice(0, 300) });
    return label;
  }

  /** A web page (a search result or a page read). Only http(s) addresses are kept; the same address keeps its first label. */
  web(ref: { url: string; title?: string }): string | null {
    if (!/^https?:\/\//i.test(ref.url) || ref.url.length > 2000) return null;
    const key = `w:${ref.url}`;
    const known = this.byKey.get(key);
    if (known) return known;
    const label = `W${++this.w}`;
    this.byKey.set(key, label);
    this.byLabel.set(label, { label, title: (ref.title || hostOf(ref.url)).slice(0, 200), url: ref.url });
    return label;
  }

  get(label: string): AgentRef | undefined {
    return this.byLabel.get(label);
  }

  /** Every web page a tool returned this run, in label order. */
  webPages(): AgentRef[] {
    return [...this.byLabel.values()].filter((r) => r.url);
  }

  get size(): number {
    return this.byLabel.size;
  }
}

/** A Google Search result link that redirects to the page: its own host says nothing about the page. */
export const isSearchRedirect = (url: string): boolean => /^https:\/\/vertexaisearch\.cloud\.google\.com\//i.test(url);

export const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url.slice(0, 60);
  }
};

/** "[P2, W1]" or "[P2; P3]" read as "[P2][W1]", the one form the rest expects. */
export function normalizeMarks(text: string): string {
  return text.replace(/\[\s*([PW]\d+(?:\s*[,;&]\s*[PW]?\d+)+)\s*\]/gi, (_m, inner: string) => {
    let kind = "P";
    return inner
      .split(/\s*[,;&]\s*/)
      .map((piece) => {
        const m = /^([PW])?(\d+)$/i.exec(piece.trim());
        if (!m) return "";
        if (m[1]) kind = m[1].toUpperCase();
        return `[${kind}${m[2]}]`;
      })
      .join("");
  });
}

export interface CitedAnswer {
  /** The answer with unknown labels removed (known ones stay, for chips in place). */
  text: string;
  /** The labels it cites, in order of first use, each one something a tool returned. */
  refs: AgentRef[];
}

/** Keep the citations that name something a tool returned; drop the rest from the text. No warning: an uncited line is general knowledge. */
export function readRefs(raw: string, registry: RefRegistry): CitedAnswer {
  const text = normalizeMarks(raw).replace(/\[([PW]\d+)\]/g, (mark, label: string) => (registry.get(label) ? mark : ""));
  const seen = new Set<string>();
  const refs: AgentRef[] = [];
  for (const m of text.matchAll(/\[([PW]\d+)\]/g)) {
    const label = m[1]!;
    if (seen.has(label)) continue;
    seen.add(label);
    refs.push(registry.get(label)!);
  }
  return { text: text.replace(/[ \t]+([.,;:!?])/g, "$1"), refs };
}
