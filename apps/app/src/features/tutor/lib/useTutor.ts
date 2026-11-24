import { runStructured, type Trace, type TutorMode } from "@learning-os/kernel";
import { weakConcepts } from "@learning-os/learner-model";
import { PackSchema, parseVisualEnvelope, VisualEnvelopeSchema, type Message, type Thread } from "@learning-os/schema";
import { useLiveQuery } from "dexie-react-hooks";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { saveSearchEntry } from "@/components/SearchSuggestions";
import { db } from "@/data/db";
import { ASK_PASSAGES, labelPassages, readCitations, type Sent } from "@/features/library/lib/ask";
import { rerankingRetriever } from "@/features/library/lib/retriever";
import { loadStudyState } from "@/features/study/lib/learner";
import { packKeyFor } from "@/features/study/lib/store";
import { useStudyDeps, useUid } from "@/features/study/lib/useStudyDeps";
import { getEnv, runOtherWay, runTask, trackedKernel } from "@/kernel/runtime";
import { indexMaterial, loadMaterial } from "./material";
import { buildTurnTask, planTurn, recentHistory, visualTask, type VisualKind } from "./turn";

export type StoredMessage = Message & { threadId: string; taskId?: string };

export type Pending =
  | { phase: "searching" }
  | { phase: "answering"; target: "device" | "cloud"; text: string; sources: number }
  | { phase: "failed"; reason: string };

const newId = (p: string) => `${p}-${crypto.randomUUID().slice(0, 12)}`;

/** A web-grounded answer's sources, as citations that carry their address (https only, from the grounding metadata, never from the model's text). */
function webCitations(sources: readonly { uri: string; title?: string }[]): Message["citations"] {
  return sources.filter((s) => /^https:\/\//i.test(s.uri)).slice(0, 8).map((s, i) => ({ passageId: `web-${i}`, sourceId: "web", quote: s.title ?? s.uri, webUrl: s.uri }));
}

/**
 * One tutor conversation per course (and one for everything). A turn: plan its shape with the Kernel's context planner, pick
 * the material (a few retrieved passages on the device, the whole course in the cloud), run it, check the citations against
 * what was sent, and save both messages. Everything is stored on this device only.
 */
export function useTutor(courseId: string | null) {
  const threadId = `tutor-${courseId ?? "all"}`;
  const deps = useStudyDeps();
  const uid = useUid();
  const messages = useLiveQuery(async () => (await db.messages.where("threadId").equals(threadId).sortBy("createdAt")) as StoredMessage[], [threadId]);
  const thread = useLiveQuery(() => db.threads.get(threadId), [threadId]);
  const titles = useLiveQuery(async () => (await loadMaterial(courseId)).titles, [courseId]);
  const [pending, setPending] = useState<Pending | null>(null);
  const [mode, setModeState] = useState<TutorMode>("guide");
  const [web, setWeb] = useState(false);
  const abort = useRef<AbortController | null>(null);

  // The mode and the web switch are part of the thread, so they come back when the learner does.
  useEffect(() => {
    if (thread) {
      setModeState(thread.mode);
      setWeb(thread.scope.web);
    }
  }, [thread?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveThread = useCallback(
    async (patch: Partial<Thread>) => {
      const prior = await db.threads.get(threadId);
      const next: Thread = { id: threadId, courseId, mode, scope: { course: true, sourceIds: [], web }, summary: "", messageCount: 0, updatedAt: Date.now(), ...prior, ...patch };
      await db.threads.put(next);
    },
    [threadId, courseId, mode, web],
  );
  const setMode = (m: TutorMode) => {
    setModeState(m);
    void saveThread({ mode: m });
  };
  const toggleWeb = (on: boolean) => {
    setWeb(on);
    void saveThread({ scope: { course: true, sourceIds: [], web: on } });
  };

  const send = useCallback(
    async (text: string) => {
      const question = text.trim();
      if (!question || pending?.phase === "searching" || pending?.phase === "answering") return;
      const controller = new AbortController();
      abort.current = controller;
      const history = (await db.messages.where("threadId").equals(threadId).sortBy("createdAt")) as StoredMessage[];
      await db.messages.put({ id: newId("m"), threadId, role: "user", text: question, blocks: [], citations: [], createdAt: Date.now() });
      setPending({ phase: "searching" });
      try {
        const material = await loadMaterial(courseId);
        await indexMaterial(material);
        const plan = planTurn({
          env: getEnv(),
          mode,
          web,
          question,
          scopeTokens: material.tokens,
          passageCount: material.passages.length,
          threadTokens: Math.ceil(history.reduce((n, m) => n + m.text.length, 0) / 4),
        });
        // Whole course for a cloud turn that can take it (no ranking, more accurate for broad questions); a few retrieved passages otherwise.
        let chosen = material.passages;
        if (plan.shape === "retrieve" || web) {
          const ids = [...material.titles.keys()];
          const hits = await rerankingRetriever(trackedKernel()).search(question, { k: Math.max(plan.passages, 1) || ASK_PASSAGES, scope: { sourceIds: ids }, signal: controller.signal });
          chosen = hits.map((h) => h.passage);
        } else chosen = material.passages.slice(0, 200);
        const sent: Sent[] = labelPassages(chosen, new Map([...material.titles].map(([id, title]) => [id, { id, title }])));
        const weak = mode === "quiz" ? await weakTitles(courseId, deps, uid) : [];
        const course = courseId ? await db.courses.get(courseId) : undefined;
        const task = buildTurnTask({
          mode,
          question,
          courseTitle: course?.title ?? null,
          sent,
          history: recentHistory(history, plan.target === "cloud" ? 8 : 2).map((m) => ({ role: m.role, text: m.text })),
          weak,
          web,
        });
        setPending({ phase: "answering", target: plan.target ?? "cloud", text: "", sources: sent.length });
        const result = await runTask({ ...task, signal: controller.signal }, (chunk) => setPending((p) => (p?.phase === "answering" ? { ...p, text: p.text + chunk } : p)));
        if (result.status !== "done") {
          setPending({ phase: "failed", reason: "You are offline and this needs the cloud. Ask again when you are back online." });
          return;
        }
        const checked = readCitations(result.text, sent);
        const citations = web && (result.groundingSources?.length ?? 0) > 0 ? [...checked.citations.map(({ passageId, sourceId, quote }) => ({ passageId, sourceId, quote })), ...webCitations(result.groundingSources ?? [])] : checked.citations.map(({ passageId, sourceId, quote }) => ({ passageId, sourceId, quote }));
        const t = result.trace;
        const messageId = newId("m");
        if (web) await saveSearchEntry(messageId, result.searchEntryPoint);
        await db.messages.put({
          id: messageId,
          threadId,
          taskId: t.taskId,
          role: "tutor",
          text: checked.text,
          blocks: [],
          citations,
          partlyUnverified: web ? undefined : checked.partlyUnverified || undefined,
          trace: { target: t.target, reason: t.reason, passageCount: sent.length, sourceTitles: [...new Set(sent.map((s) => s.source.title))].slice(0, 10), latencyMs: t.latencyMs },
          createdAt: Date.now(),
        });
        await saveThread({ messageCount: history.length + 2, updatedAt: Date.now(), title: thread?.title ?? question.slice(0, 80) });
        setPending(null);
      } catch (error) {
        if (controller.signal.aborted) return setPending(null);
        setPending({ phase: "failed", reason: error instanceof Error ? error.message : "That did not work." });
      }
    },
    [courseId, deps, mode, pending, saveThread, thread?.title, threadId, uid, web],
  );

  /** Turn an answer into one visual (a second, schema-constrained call: tools and a response schema cannot share one request). */
  const visualize = useCallback(
    async (message: StoredMessage, kind: VisualKind): Promise<"ok" | "failed"> => {
      const kernel = trackedKernel();
      if (!kernel) return "failed";
      const question = [...(await db.messages.where("threadId").equals(threadId).sortBy("createdAt"))].reverse().find((m) => m.role === "user" && m.createdAt <= message.createdAt)?.text ?? "";
      try {
        const result = await runStructured(kernel, visualTask(kind, message.text, question), VisualEnvelopeSchema, { escalate: true });
        if (result.status !== "done") return "failed";
        const parsed = parseVisualEnvelope(result.value);
        if (parsed.envelope.blocks.length === 0) return "failed";
        await db.messages.update(message.id, { blocks: [...message.blocks, ...parsed.envelope.blocks].slice(0, 12) });
        return "ok";
      } catch {
        return "failed";
      }
    },
    [threadId],
  );

  const stop = () => abort.current?.abort();
  const clear = useCallback(async () => {
    await db.transaction("rw", db.messages, db.threads, async () => {
      await db.messages.where("threadId").equals(threadId).delete();
      await db.threads.delete(threadId);
    });
    setPending(null);
  }, [threadId]);

  const runOther = useCallback((message: StoredMessage, onChunk: (t: string) => void) => (message.taskId && message.trace ? runOtherWay({ taskId: message.taskId, target: message.trace.target } as Trace, onChunk) : Promise.resolve(null)), []);

  return useMemo(() => ({ messages: messages ?? [], loaded: messages !== undefined, titles: titles ?? new Map<string, string>(), pending, mode, setMode, web, toggleWeb, send, stop, clear, visualize, runOther }), [messages, titles, pending, mode, web, send, clear, visualize, runOther]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Titles of the concepts the learner model says need work, across the course's units (for Quiz me). */
async function weakTitles(courseId: string | null, deps: ReturnType<typeof useStudyDeps>, uid: string): Promise<string[]> {
  const rows = courseId ? await db.packs.where("courseId").equals(courseId).toArray() : await db.packs.toArray();
  const out: string[] = [];
  for (const row of rows) {
    const pack = PackSchema.safeParse(row.pack);
    if (!pack.success) continue;
    const state = await loadStudyState(packKeyFor(uid, pack.data.id), deps);
    const byId = new Map(pack.data.concepts.map((c) => [c.id, c.title]));
    for (const w of weakConcepts(state, pack.data, Date.now())) if (byId.has(w.conceptId)) out.push(byId.get(w.conceptId)!);
  }
  return out.slice(0, 5);
}
