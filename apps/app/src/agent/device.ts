import type { AgentRef } from "@learning-os/schema";
import { KernelError } from "@learning-os/kernel";
import { getRuntimeState, deviceOnlyNow, runTask } from "@/kernel/runtime";
import { askTask, labelPassages, readCitations } from "@/features/library/lib/ask";
import { bm25Retriever } from "@/features/library/lib/retriever";
import { indexMaterial, loadMaterial } from "@/features/tutor/lib/material";
import type { AgentScope } from "./tools";

/** Offline, with "device only" on, or with the cloud allowance used up, ask surfaces answer on the device (plan 3.3 Routing). */
export function deviceAnswerNow(): boolean {
  const s = getRuntimeState();
  return !s.online || s.routePref === "device" || deviceOnlyNow();
}

export interface DeviceAnswer {
  /** "unavailable": no connection and no on-device model to answer with. */
  status: "done" | "nothing" | "unavailable" | "failed" | "stopped";
  text: string;
  refs: AgentRef[];
  passages: number;
}

/**
 * The single-step device answer (as before the agent): keyword search over the scope's units and sources, then one
 * on-device answer from the best six passages, with citations checked against what was sent.
 */
export async function answerOnDevice(question: string, scope: AgentScope, onText?: (text: string) => void, signal?: AbortSignal): Promise<DeviceAnswer> {
  const material = await loadMaterial(scope.courseId ?? null, scope.sourceIds ?? []);
  await indexMaterial(material);
  const ids = [...material.titles.keys()];
  const hits = ids.length ? await bm25Retriever.search(question, { k: 6, scope: { sourceIds: ids }, signal }) : [];
  if (hits.length === 0) return { status: "nothing", text: "", refs: [], passages: 0 };
  const titles = new Map(ids.map((id) => [id, { id, title: material.titles.get(id) ?? "Source" }]));
  const sent = labelPassages(
    hits.map((h) => h.passage),
    titles,
  );
  let text = "";
  try {
    // Not queued: a queued answer would never come back into the thread (MD-481). Without a model here, it says so now.
    const result = await runTask({ ...askTask(question, sent), queueIfOffline: false, signal }, (chunk) => {
      text += chunk;
      onText?.(text);
    });
    if (result.status === "queued") return { status: "unavailable", text: "", refs: [], passages: sent.length };
    const answered = readCitations(result.text, sent);
    const refs: AgentRef[] = answered.citations.map((c) => ({ label: c.label, title: c.title.slice(0, 200), sourceId: c.sourceId.slice(0, 80), passageId: c.passageId.slice(0, 120), quote: c.quote.slice(0, 300) }));
    return { status: "done", text: answered.text, refs, passages: sent.length };
  } catch (error) {
    if (signal?.aborted) return { status: "stopped", text, refs: [], passages: sent.length };
    if (error instanceof KernelError) return { status: error.code === "OFFLINE" || error.code === "NEEDS_LOCAL_MODEL" ? "unavailable" : "failed", text: "", refs: [], passages: sent.length };
    return { status: "failed", text, refs: [], passages: sent.length };
  }
}
