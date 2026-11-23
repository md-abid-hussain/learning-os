import { useEffect, useMemo, useState } from "react";
import type { CodePassage } from "@learning-os/kernel";
import type { Pack, Question } from "@learning-os/schema";
import { getKernel } from "@/ai/runtime";
import { chooseQuestionPassages } from "./packSearch";
import { passagesForQuestion } from "./passages";

/**
 * The passages a hint or a mark may lean on for a question. They start as every passage of the question's concepts (the Kernel
 * picks by BM25 from those at once); when the best two are close, a model settles it and the chosen passage replaces them.
 */
export function useQuestionPassages(pack: Pack, question: Question): CodePassage[] {
  const own = useMemo(() => passagesForQuestion(pack, question), [pack, question]);
  const [chosen, setChosen] = useState<{ question: Question; passages: CodePassage[] } | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    void chooseQuestionPassages(getKernel(), pack, question, abort.signal).then((passages) => {
      if (!abort.signal.aborted) setChosen({ question, passages });
    });
    return () => abort.abort();
  }, [pack, question]);
  return chosen?.question === question ? chosen.passages : own;
}
