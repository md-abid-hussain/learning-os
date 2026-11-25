import { leaksAnswer, squash } from "@/features/study/lib/hintLeak";

/**
 * A hint must never state the final answer. Snap & Solve has no answer key when it writes a hint (the solution comes only
 * if the learner asks), so this checks the shapes a final answer takes, in code, before a hint is shown: "the answer is",
 * a bare "x = 7", a closing "3 × 5 + 4 = 19". If the worked answer is already known it is also checked. The check errs on
 * the side of refusing: a refused hint is written again, then replaced by a fixed nudge that never carries an answer.
 */

const ANSWER_PHRASE = /\b(?:the\s+)?(?:final\s+)?(?:answer|solution|result)\s*(?:is|are|=|:)|\bso\s+(?:the\s+)?[a-z]\s+(?:is|equals)\s+-?\d|\bthe\s+value\s+of\s+[a-z]\s+is\s+-?\d|\b[a-z]\s+(?:is|equals)\s+-?\d/i;
/** Answers stated without "answer" or "=": "so you get 19", "that gives you 19", "it comes to 19", "you end up with 19", "equals 19". */
const REPORTED_RESULT = /\b(?:(?:you|we|i)\s+(?:will\s+|should\s+|then\s+|now\s+)?(?:get|got|obtain|end\s+up\s+with|arrive\s+at|reach|are\s+left\s+with|find)|you'll\s+(?:get|find)|(?:that|it)'?s|it\s+equals|(?:that|this|it)\s+makes|comes\s+to|is\s+left\s+with|(?:that|this|which|it)\s+gives(?:\s+you)?|giving\s+you|totals?)\s+(?:a\s+(?:total|result|value|number)\s+of\s+|about\s+|exactly\s+)?-?\d+(?:[.,]\d+)?(?![\w.]*\w|\s*[-+×x*/÷^(=]|\s+(?:times|equations?|steps?|options?|cases?|triangles?|ways|unknowns?|terms?|parts?|pieces?|values?|numbers?|sides?|solutions?|groups?|variables?|rules?|checks?)\b)/i;
const BARE_ASSIGNMENT = /(?<![A-Za-z0-9)\]}^_])[A-Za-z]\s*=\s*[-−]?\s*\d+(?:[.,]\d+)?(?:\s*\/\s*\d+)?(?![\w.]*\w|\s*[-+×x*/÷^(])/;
const prepare = (text: string) => text.replace(/\$/g, " ").replace(/\\(?:times|cdot)/g, "×").replace(/\\div/g, "÷").replace(/[−‒–]/g, "-");

/**
 * A clause of plain arithmetic that closes on a number ("3 × 5 + 4 = 19"): with no unknown left in it, that is the last
 * step rather than a hint. An equation that still has a letter in it ("3(x - 2) = 15") is a middle step and is allowed.
 */
function closesArithmetic(text: string): boolean {
  for (const match of text.matchAll(/=/g)) {
    const at = match.index ?? 0;
    if (!/^\s*-?\d+(?:[.,]\d+)?(?![\w.]*\w)/.test(text.slice(at + 1))) continue;
    const clause = (text.slice(0, at).split(/[:;!?\n]|\.\s/).pop() ?? "").trimEnd();
    const tail = /\d[\d\s.,+\-×*/÷^()]*$/.exec(clause)?.[0];
    if (!tail || !/[+\-×*/÷^]/.test(tail)) continue;
    if (/\b[b-hj-zB-HJ-Z]\b|\d[a-zA-Z]/.test(clause)) continue;
    return true;
  }
  return false;
}

export function stateFinalAnswer(hint: string, knownAnswer?: string): boolean {
  if (squash(hint).length === 0) return false;
  const text = prepare(hint);
  if (ANSWER_PHRASE.test(text) || REPORTED_RESULT.test(text) || BARE_ASSIGNMENT.test(text)) return true;
  if (closesArithmetic(text)) return true;
  if (knownAnswer && knownAnswer.trim()) return leaksAnswer(hint, { type: "numeric", answer: knownAnswer });
  return false;
}

/** What a hint says when the device's own is refused twice. Fixed text: it cannot carry an answer. */
export const FALLBACK_HINTS: readonly string[] = [
  "Write down what the question gives you and what it asks you to find. Which idea from your lessons connects the two?",
  "Pick the first step you are sure about and try it. What does it leave you with?",
  "Check your last step by putting it back into the question. If it does not fit, look for where it went wrong.",
];

export const fallbackHint = (rung: number): string => FALLBACK_HINTS[Math.min(Math.max(rung, 1), FALLBACK_HINTS.length) - 1]!;
