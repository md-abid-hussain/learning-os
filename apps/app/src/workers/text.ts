import type { Passage } from "@learning-os/schema";

/**
 * Plain text processing for sources: web page to text, text to passages. Pure functions with no DOM, so they run in the CPU
 * worker, on the main thread as a fallback, and in tests.
 */

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "-", mdash: "-", hellip: "..." };

function decode(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Math.min(Number(n), 0x10ffff)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(Math.min(parseInt(n, 16), 0x10ffff)))
    .replace(/&([a-z]+);/gi, (m, name: string) => ENTITIES[name.toLowerCase()] ?? m);
}

/** The readable text of an HTML page: scripts, styles and page furniture removed, block tags turned into paragraph breaks. */
export function htmlToText(html: string): string {
  const main = /<(article|main)\b[^>]*>([\s\S]*?)<\/\1>/i.exec(html)?.[2] ?? /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(html)?.[1] ?? html;
  const cleaned = main
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|template|svg|nav|header|footer|aside|form|iframe)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|section|article|li|ul|ol|h[1-6]|tr|table|blockquote|pre)>/gi, "\n\n")
    .replace(/<(br|hr)\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  return decode(cleaned)
    .split(/\n{2,}/)
    .map((p) => p.replace(/[ \t\f\v]+/g, " ").replace(/\s*\n\s*/g, " ").trim())
    .filter(Boolean)
    .join("\n\n");
}

/** A short stable hash (FNV-1a) so a passage keeps its id when its text and place do not change. */
export function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

const words = (s: string) => (s.match(/\S+/g) ?? []).length;

export interface ChunkOptions {
  /** Aim for at least this many words per passage (the last one may be shorter). */
  minWords?: number;
  maxWords?: number;
}

/**
 * Splits text into passages of about 120 to 200 words (architecture.md section 4) on paragraph and sentence boundaries, with
 * ids derived from the source id, the position and the text, so re-ingesting the same source gives the same ids.
 */
export function chunkText(sourceId: string, text: string, options: ChunkOptions = {}): Passage[] {
  const min = options.minWords ?? 120;
  const max = options.maxWords ?? 200;
  const units: string[] = [];
  for (const para of text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)) {
    if (words(para) <= max) {
      units.push(para);
      continue;
    }
    // A long paragraph is cut at sentence ends; a sentence longer than the limit is cut by words.
    let current = "";
    for (const sentence of para.split(/(?<=[.!?])\s+/)) {
      for (const piece of words(sentence) > max ? sentence.match(new RegExp(`(?:\\S+\\s*){1,${max}}`, "g")) ?? [sentence] : [sentence]) {
        if (current && words(current) + words(piece) > max) {
          units.push(current);
          current = "";
        }
        current = current ? `${current} ${piece}` : piece.trim();
      }
    }
    if (current) units.push(current);
  }
  const passages: Passage[] = [];
  let buffer = "";
  const flush = () => {
    const body = buffer.trim();
    if (!body) return;
    const ord = passages.length;
    passages.push({ id: `${sourceId}-${ord}-${hash(body)}`.slice(0, 80), sourceId, ord, text: body, tokens: Math.max(1, Math.ceil(body.length / 4)) });
    buffer = "";
  };
  for (const unit of units) {
    if (buffer && words(buffer) >= min) flush();
    if (buffer && words(buffer) + words(unit) > max) flush();
    buffer = buffer ? `${buffer}\n\n${unit}` : unit;
  }
  flush();
  return passages;
}
