/**
 * Pack search: BM25 in plain code. No model, no network, no embeddings (the Firebase AI Logic SDK has none), so it works
 * offline and answers in milliseconds. A model may then re-rank the top few (see `rerank.ts`), but this ranking alone is
 * always a usable answer.
 *
 * Deterministic: the same documents and query give the same order, and equal scores keep the order the documents were
 * added in. The index is plain data (`toJSON` / `Bm25Index.fromJSON`) so it can be kept with the pack it was built from.
 */

export interface SearchDoc {
  /** Unique within an index. */
  id: string;
  /** What kind of thing this is ("concept", "passage", "question", "example"), for the screen to say. */
  kind?: string;
  /** A short title; counted in the match like the text, and counted twice (a title hit is a strong hit). */
  label?: string;
  text: string;
}

export interface SearchHit<D extends SearchDoc = SearchDoc> {
  doc: D;
  score: number;
}

const STOP = new Set(
  "of to in is it as at be by do on or an we he if my no so up us am the and for are but not you your what which that this with from have has had was were will would can could should how why when where who whom does did its it's into than then them they their there these those about also any all each more most some such only own same too very just our out over under again further once here both few other off per via".split(
    " ",
  ),
);

/** A light stem, so "reflections" finds "reflection" and "ratios" finds "ratio". */
const stem = (word: string): string => {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && word.endsWith("s") && !word.endsWith("ss") && !word.endsWith("us")) return word.slice(0, -1);
  return word;
};

/**
 * Words and symbols as search terms.
 *
 * - Letters and digits of any script make words (so Hindi, Arabic, Chinese words and "x2" are found). Words are lower-cased
 *   and NFKC-normalised (so "ﬁ", full-width digits, "²" and "₂" fold to plain forms: "x²" and "x2" are the same term) and lightly stemmed.
 * - One letter or digit is kept when it is a number or a Latin variable ("x", "2"), because in maths those carry meaning.
 *   One-letter English words ("a", "i") are dropped.
 * - Maths symbols that mean something on their own (`∫ ∑ √ π ∂ ∞ ≤ ≥ ≠ ± ∆ θ λ …`) become terms too, so "integral ∫" and
 *   "√" find the passages that use them.
 * - Text with no spaces (Chinese, Japanese) is also split into single characters, since there is no word boundary to find.
 */
export function tokenize(text: string): string[] {
  const folded = text
    .normalize("NFKC")
    .toLowerCase();
  const out: string[] = [];
  for (const m of folded.matchAll(/[\p{L}\p{N}]+|[∫∑∏√∂∞≤≥≠≈±∆∇∈∉⊂⊆∪∩∀∃→⇒⇔πθλμσωΩ°%]/gu)) {
    const raw = m[0];
    if (/^[\p{L}\p{N}]+$/u.test(raw)) {
      const han = raw.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/gu);
      if (han && han.length >= raw.length / 2) {
        // No spaces between words in these scripts: single characters, and pairs for a little context.
        const chars = [...raw];
        out.push(...chars);
        for (let i = 0; i + 1 < chars.length; i += 1) out.push(chars[i]! + chars[i + 1]!);
        continue;
      }
      if (raw.length === 1) {
        if (/[a-z0-9]/.test(raw) && raw !== "a" && raw !== "i") out.push(raw);
        else if (!/[a-z]/.test(raw)) out.push(raw);
        continue;
      }
      if (STOP.has(raw)) continue;
      out.push(stem(raw));
    } else {
      out.push(raw);
    }
  }
  return out;
}

/** The standard BM25 constants. */
const K1 = 1.2;
const B = 0.75;

interface IndexJson {
  v: 1;
  docs: SearchDoc[];
}

export class Bm25Index<D extends SearchDoc = SearchDoc> {
  private readonly docs: D[];
  private readonly lengths: number[] = [];
  private readonly termFreqs: Map<string, number>[] = [];
  /** Term → ids (positions) of the documents that hold it. */
  private readonly postings = new Map<string, number[]>();
  private readonly avgLength: number;

  constructor(docs: readonly D[]) {
    // A duplicate id would make two hits indistinguishable, so the first one wins.
    const seen = new Set<string>();
    this.docs = docs.filter((d) => (seen.has(d.id) ? false : (seen.add(d.id), true)));
    this.docs.forEach((doc, at) => {
      // The label counts twice: a hit in a title says more than one in a long paragraph.
      const terms = [...tokenize(doc.label ?? ""), ...tokenize(doc.label ?? ""), ...tokenize(doc.text)];
      const freqs = new Map<string, number>();
      for (const t of terms) freqs.set(t, (freqs.get(t) ?? 0) + 1);
      this.termFreqs.push(freqs);
      this.lengths.push(terms.length);
      for (const t of freqs.keys()) {
        const list = this.postings.get(t);
        if (list) list.push(at);
        else this.postings.set(t, [at]);
      }
    });
    this.avgLength = this.docs.length === 0 ? 0 : this.lengths.reduce((a, b) => a + b, 0) / this.docs.length;
  }

  get size(): number {
    return this.docs.length;
  }

  /** Documents best first; those that match nothing are left out. Ties keep the order the documents were added in. */
  search(query: string, limit = 10): SearchHit<D>[] {
    // A very long query is cut: the first words say what it is about, and the work grows with their number.
    const terms = [...new Set(tokenize(query.slice(0, 2000)))].slice(0, 200);
    if (terms.length === 0 || this.docs.length === 0 || limit <= 0) return [];
    const n = this.docs.length;
    const scores = new Map<number, number>();
    for (const term of terms) {
      const posting = this.postings.get(term);
      if (!posting) continue;
      // The "+1" form of the idf never goes negative, so a word in every document still counts a little.
      const idf = Math.log(1 + (n - posting.length + 0.5) / (posting.length + 0.5));
      for (const at of posting) {
        const tf = this.termFreqs[at]!.get(term)!;
        const norm = 1 - B + B * (this.lengths[at]! / (this.avgLength || 1));
        scores.set(at, (scores.get(at) ?? 0) + idf * ((tf * (K1 + 1)) / (tf + K1 * norm)));
      }
    }
    return [...scores.entries()]
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .slice(0, limit)
      .map(([at, score]) => ({ doc: this.docs[at]!, score }));
  }

  toJSON(): IndexJson {
    return { v: 1, docs: this.docs };
  }

  static fromJSON<D extends SearchDoc = SearchDoc>(json: unknown): Bm25Index<D> | null {
    const value = json as IndexJson | null;
    if (!value || value.v !== 1 || !Array.isArray(value.docs)) return null;
    return new Bm25Index<D>(value.docs as D[]);
  }
}
