import type { CodePassage } from "@learning-os/kernel";
import type { Pack, Question } from "@learning-os/schema";

/**
 * The passages of a pack, for the Kernel's passage lookup and the Study coach's `pack_lookup` tool: each concept's summary,
 * then the paragraphs of its standard explanation, then its key points, then its search terms (the questions it answers and
 * its other names, written at build time) so a paraphrased question finds it offline with no model call. Ids are `conceptId#n` (`#0` is the summary), stable for a given pack
 * version, so a tool result can name a passage and the screen can find it again.
 */
export function packPassages(pack: Pick<Pack, "concepts">, conceptIds?: readonly string[]): CodePassage[] {
  const only = conceptIds ? new Set(conceptIds) : null;
  const passages: CodePassage[] = [];
  for (const concept of pack.concepts) {
    if (only && !only.has(concept.id)) continue;
    passages.push({ id: `${concept.id}#0`, label: concept.title, text: concept.summary });
    const paragraphs = concept.explanations.standard
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean);
    paragraphs.forEach((text, i) => passages.push({ id: `${concept.id}#${i + 1}`, label: concept.title, text }));
    if (concept.keyPoints?.length) passages.push({ id: `${concept.id}#key`, label: concept.title, text: `Key points: ${concept.keyPoints.join("; ")}` });
    const terms = concept.searchTerms;
    if (terms && (terms.questions.length || terms.alsoCalled.length)) {
      const parts = [terms.questions.length ? `Questions this answers: ${terms.questions.join(" ")}` : "", terms.alsoCalled.length ? `Also called: ${terms.alsoCalled.join(", ")}.` : ""];
      passages.push({ id: `${concept.id}#terms`, label: concept.title, text: parts.filter(Boolean).join(" ") });
    }
  }
  return passages;
}

/** The passages a question's own concepts hold, which the Kernel searches for the one that bears on the question. */
export const passagesForQuestion = (pack: Pick<Pack, "concepts">, question: Pick<Question, "conceptIds">): CodePassage[] => packPassages(pack, question.conceptIds);
