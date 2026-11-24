import { useCallback, useMemo, useState } from "react";
import { db } from "@/data/db";
import { trackedKernel } from "@/kernel/runtime";
import { useKernelRun } from "@/kernel/useKernelRun";
import { ASK_PASSAGES, askTask, labelPassages, readCitations, type Answered, type Sent } from "./ask";
import { ensureIndexed, rerankingRetriever } from "./retriever";

export type LibraryAskState =
  | { phase: "idle" }
  | { phase: "searching"; question: string }
  /** Nothing in the library matched, so no model was asked. */
  | { phase: "nothing"; question: string }
  | { phase: "answering"; question: string; sent: Sent[] }
  | { phase: "done"; question: string; sent: Sent[]; answered: Answered };

/**
 * Ask across the library (product-spec 3.5): BM25 in the worker for candidates, the device rerank for the top few, then the
 * Kernel answers from those passages only. Citations are checked against what was sent before they are shown.
 */
export function useLibraryAsk() {
  const run = useKernelRun();
  const [state, setState] = useState<LibraryAskState>({ phase: "idle" });
  const { reset, run: start } = run;

  const ask = useCallback(
    async (question: string, sourceIds?: readonly string[]) => {
      const q = question.trim();
      if (!q) return;
      reset();
      setState({ phase: "searching", question: q });
      await ensureIndexed();
      const retriever = rerankingRetriever(trackedKernel());
      const hits = await retriever.search(q, { k: ASK_PASSAGES, scope: sourceIds ? { sourceIds } : undefined });
      if (hits.length === 0) return setState({ phase: "nothing", question: q });
      const rows = await db.sources.bulkGet([...new Set(hits.map((h) => h.passage.sourceId))]);
      const sources = new Map(rows.flatMap((r) => (r ? [[r.id, { id: r.id, title: r.title }] as const] : [])));
      const sent = labelPassages(hits.map((h) => h.passage), sources);
      setState({ phase: "answering", question: q, sent });
      await start(askTask(q, sent));
    },
    [reset, start],
  );

  // The finished answer, with its citations checked against what was sent.
  const view = useMemo<LibraryAskState>(() => {
    if (state.phase === "answering" && run.state.status === "done") return { phase: "done", question: state.question, sent: state.sent, answered: readCitations(run.state.text, state.sent) };
    return state;
  }, [state, run.state.status, run.state.text]);

  const clear = useCallback(() => {
    reset();
    setState({ phase: "idle" });
  }, [reset]);

  return { state: view, run: run.state, ask, stop: run.stop, clear };
}
