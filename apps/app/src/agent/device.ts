import type { AgentRef } from "@learning-os/schema";
import { KernelError } from "@learning-os/kernel";
import { getEnv, getRuntimeState, deviceOnlyNow, runTask } from "@/kernel/runtime";
import { askTask, labelPassages, readCitations } from "@/features/library/lib/ask";
import { bm25Retriever } from "@/features/library/lib/retriever";
import { indexMaterial, loadMaterial } from "@/features/tutor/lib/material";
import { expandingRetriever, retrieveForTurn } from "@/features/tutor/lib/retrieve";
import { DEVICE_CHARS } from "@/features/tutor/lib/turn";
import type { AgentScope } from "./tools";

/**
 * Offline, with "device only" on, or with the cloud allowance used up, ask surfaces answer on the device (plan 3.3 Routing).
 * The allowance used to be missed here, so a learner past it saw "check your connection" from a refused cloud call (MD-511).
 */
export function deviceAnswerNow(): boolean {
  const s = getRuntimeState();
  return !s.online || s.routePref === "device" || deviceOnlyNow() || getEnv().cloudBudgetExhausted;
}

export interface DeviceAnswer {
  /** "unavailable": no on-device model to answer with, and no cloud either (`why`: offline, or the allowance used up). */
  status: "done" | "nothing" | "unavailable" | "failed" | "stopped";
  why?: "offline" | "allowance";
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
  // The question and its expansion in the course's words; the course card for a question about the course; summaries on a miss (MD-511).
  const found = await retrieveForTurn({ question, material, k: 6, retriever: expandingRetriever(bm25Retriever, material.vocabulary), signal });
  if (found.length === 0) return { status: "nothing", text: "", refs: [], passages: 0 };
  const titles = new Map(ids.map((id) => [id, { id, title: material.titles.get(id) ?? "Source" }]));
  // Each passage cut to what the device budget counts for it (the card is kept whole: it is short by design).
  const sized = found.map((p) => (p.id === material.card?.id || p.text.length <= DEVICE_CHARS.passage ? p : { ...p, text: `${p.text.slice(0, DEVICE_CHARS.passage - 1)}…` }));
  const sent = labelPassages(sized, titles);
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
    if (error instanceof KernelError) {
      if (error.code === "CLOUD_LIMIT_REACHED") return { status: "unavailable", why: "allowance", text: "", refs: [], passages: sent.length };
      return { status: error.code === "OFFLINE" || error.code === "NEEDS_LOCAL_MODEL" ? "unavailable" : "failed", why: "offline", text: "", refs: [], passages: sent.length };
    }
    return { status: "failed", text, refs: [], passages: sent.length };
  }
}
