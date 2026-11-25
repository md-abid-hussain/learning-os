import { runStructured, type Trace, type TutorMode } from "@learning-os/kernel";
import { weakConcepts } from "@learning-os/learner-model";
import { PackSchema, parseVisualEnvelope, VisualEnvelopeSchema, type Message, type Thread } from "@learning-os/schema";
import { useLiveQuery } from "dexie-react-hooks";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { saveSearchEntry } from "@/components/SearchSuggestions";
import { db } from "@/data/db";
import { ASK_PASSAGES, labelPassages, readCitations, type Sent } from "@/features/library/lib/ask";
import { rerankingRetriever } from "@/features/library/lib/retriever";
import { loadStudyState, recordStudyEvent } from "@/features/study/lib/learner";
import { packKeyFor } from "@/features/study/lib/store";
import { useStudyDeps, useUid } from "@/features/study/lib/useStudyDeps";
import { getEnv, runOtherWay, runTask, trackedKernel } from "@/kernel/runtime";
import { indexMaterial, loadMaterial, pinChoices } from "./material";
import { buildTurnTask, planTurn, recentHistory, visualTask, type VisualKind } from "./turn";
import { DEVICE_COULD_NOT, isBadReply, isEcho } from "./echo";
import { deviceSizedTurn, ranWholeOnDevice } from "./replan";
import { cleanSummary, planSummary, summaryKey, summaryTask, uncovered } from "./summary";
import { candidateConcepts, isAnswerTurn, resolveVerdicts, verdictEvent, verdictTask, VerdictSchema } from "./verdict";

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
  const pinned = useMemo(() => thread?.scope.sourceIds ?? [], [thread?.scope.sourceIds]);
  const choices = useLiveQuery(() => pinChoices(courseId), [courseId]);
  const titles = useLiveQuery(async () => (await loadMaterial(courseId)).titles, [courseId]);
  const [pending, setPending] = useState<Pending | null>(null);
  const [mode, setModeState] = useState<TutorMode>("guide");
  const [web, setWeb] = useState(false);
  /** What the last Quiz me / Check my work answer wrote to the learner's progress, shown under that message. */
  const [recorded, setRecorded] = useState<{ messageId: string; items: Noted[] } | null>(null);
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
      const next: Thread = { id: threadId, courseId, mode, scope: { course: true, sourceIds: pinned, web }, summary: "", messageCount: 0, updatedAt: Date.now(), ...prior, ...patch };
      await db.threads.put(next);
    },
    [threadId, courseId, mode, web, pinned],
  );
  const setMode = (m: TutorMode) => {
    setModeState(m);
    void saveThread({ mode: m });
  };
  const toggleWeb = (on: boolean) => {
    setWeb(on);
    void saveThread({ scope: { course: true, sourceIds: pinned, web: on } });
  };

  const setPinned = (ids: string[]) => void saveThread({ scope: { course: true, sourceIds: ids, web } });

  const send = useCallback(
    async (text: string) => {
      const question = text.trim();
      if (!question || pending?.phase === "searching" || pending?.phase === "answering") return;
      const controller = new AbortController();
      abort.current = controller;
      setRecorded(null);
      const history = (await db.messages.where("threadId").equals(threadId).sortBy("createdAt")) as StoredMessage[];
      await db.messages.put({ id: newId("m"), threadId, role: "user", text: question, blocks: [], citations: [], createdAt: Date.now() });
      setPending({ phase: "searching" });
      try {
        const covered = ((await db.kv.get(summaryKey(threadId)))?.value as number | undefined) ?? 0;
        const summary = (await db.threads.get(threadId))?.summary ?? "";
        const material = await loadMaterial(courseId, pinned);
        await indexMaterial(material);
        const plan = planTurn({
          env: getEnv(),
          mode,
          web,
          question,
          scopeTokens: material.tokens,
          passageCount: material.passages.length,
          // What the device would carry: the summary and the messages it does not cover, not the whole thread.
          threadTokens: Math.ceil(uncovered(history, covered).reduce((n, m) => n + m.text.length, 0) / 4),
          summaryTokens: Math.ceil(summary.length / 4),
        });
        // Whole course for a cloud turn that can take it (no ranking, more accurate for broad questions); a few retrieved passages otherwise.
        let chosen = material.passages;
        if (plan.shape === "retrieve" || web) {
          const ids = [...material.titles.keys()];
          const hits = await rerankingRetriever(trackedKernel()).search(question, { k: Math.max(plan.passages, 1) || ASK_PASSAGES, scope: { sourceIds: ids }, signal: controller.signal });
          chosen = hits.map((h) => h.passage);
        } else chosen = material.passages.slice(0, 200);
        let sent: Sent[] = labelPassages(chosen, new Map([...material.titles].map(([id, title]) => [id, { id, title }])));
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
          summary,
        });
        setPending({ phase: "answering", target: plan.target ?? "cloud", text: "", sources: sent.length });
        const onChunk = (chunk: string) => setPending((p) => (p?.phase === "answering" ? { ...p, text: p.text + chunk } : p));
        let result = await runTask({ ...task, signal: controller.signal }, onChunk);
        // The first check is against everything sent, so it mostly catches empty, scrap and echo; the last one is against what the answer was really given.
        const sentText = sent.map((s) => s.passage.text).join(" ");
        if (result.status !== "done") {
          setPending({ phase: "failed", reason: "You are offline and this needs the cloud. Ask again when you are back online." });
          return;
        }
        // The whole course went to the cloud, which could not take it, and the device answered with it: if that answer is unusable, ask the device again with a prompt it can hold (no cloud retry: the cloud already failed).
        if (ranWholeOnDevice(plan.shape, result.trace.target) && isBadReply(result.text, question, sentText)) {
          const ids = [...material.titles.keys()];
          const smaller = await deviceSizedTurn({
            turn: { mode, question, courseTitle: course?.title ?? null, weak, web, summary },
            history: history.map((m) => ({ role: m.role, text: m.text })),
            titles: material.titles,
            search: async (q, k) => (await rerankingRetriever(trackedKernel()).search(q, { k, scope: { sourceIds: ids }, signal: controller.signal })).map((h) => h.passage),
          });
          setPending({ phase: "answering", target: "device", text: "", sources: smaller.sent.length });
          try {
            const again = await runTask({ ...smaller.task, signal: controller.signal }, onChunk);
            if (again.status === "done") {
              result = again;
              sent = smaller.sent;
            }
          } catch {
            // No usable device model (not ready, too large): the failed answer is dropped below with the plain message.
            if (controller.signal.aborted) return setPending(null);
          }
        }
        // A reply that only echoes the question (or is empty) is a failed device run: the cloud takes it when the policy allows, otherwise it is not saved as an answer.
        else if (isBadReply(result.text, question, sentText) && result.trace.target === "device") {
          const kernel = trackedKernel();
          if (kernel?.canEscalate(task, "invalid-output").escalate) {
            setPending({ phase: "answering", target: "cloud", text: "", sources: sent.length });
            try {
              const again = await runTask({ ...task, escalation: "invalid-output", signal: controller.signal }, onChunk);
              if (again.status === "done") result = again;
            } catch {
              // The cloud could not take it (blocked, offline, refused): the device's failed answer is dropped below.
              if (controller.signal.aborted) return setPending(null);
            }
          }
        }
        const unusable = result.trace.target === "device" ? isBadReply(result.text, question, sent.map((s) => s.passage.text).join(" ")) : isEcho(result.text, question);
        if (unusable) {
          setPending({ phase: "failed", reason: DEVICE_COULD_NOT });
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
        if (isAnswerTurn(mode, history, question) && !controller.signal.aborted) {
          const asked = [...history].reverse().find((m) => m.role === "tutor")?.text ?? "";
          const noted = await recordVerdicts({ courseId, uid, deps, asked, answer: question, reply: checked.text });
          if (noted.length > 0) setRecorded({ messageId, items: noted });
        }
        if (!controller.signal.aborted) void summarise(threadId);
      } catch (error) {
        if (controller.signal.aborted) return setPending(null);
        setPending({ phase: "failed", reason: error instanceof Error ? error.message : "That did not work." });
      }
    },
    [courseId, deps, mode, pending, pinned, saveThread, thread?.title, threadId, uid, web],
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
    await db.transaction("rw", db.messages, db.threads, db.kv, async () => {
      await db.messages.where("threadId").equals(threadId).delete();
      await db.threads.delete(threadId);
      await db.kv.delete(summaryKey(threadId));
    });
    setPending(null);
  }, [threadId]);

  const runOther = useCallback((message: StoredMessage, onChunk: (t: string) => void) => (message.taskId && message.trace ? runOtherWay({ taskId: message.taskId, target: message.trace.target } as Trace, onChunk) : Promise.resolve(null)), []);

  return useMemo(() => ({ messages: messages ?? [], loaded: messages !== undefined, titles: titles ?? new Map<string, string>(), pending, mode, setMode, web, toggleWeb, send, stop, clear, visualize, runOther, recorded, pinned, setPinned, choices: choices ?? [] }), [messages, titles, pending, mode, web, send, clear, visualize, runOther, recorded, pinned, choices]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Folds the settled older messages of a thread into its rolling summary, in the background and on the device first. Never throws. */
async function summarise(threadId: string): Promise<void> {
  const kernel = trackedKernel();
  if (!kernel) return;
  try {
    const messages = (await db.messages.where("threadId").equals(threadId).sortBy("createdAt")) as StoredMessage[];
    const covered = ((await db.kv.get(summaryKey(threadId)))?.value as number | undefined) ?? 0;
    const plan = planSummary(messages, covered);
    const thread = await db.threads.get(threadId);
    if (!plan || !thread) return;
    const result = await kernel.run(summaryTask(thread.summary, plan.fold));
    if (result.status !== "done") return;
    const text = cleanSummary(result.text);
    if (!text) return;
    // The thread may have been cleared while this ran: write only if it is still there.
    await db.transaction("rw", db.threads, db.kv, async () => {
      const now = await db.threads.get(threadId);
      if (!now) return;
      await db.threads.update(threadId, { summary: text });
      await db.kv.put({ key: summaryKey(threadId), value: plan.through, updatedAt: Date.now() });
    });
  } catch {
    // The summary is an optimisation: without it the turn simply carries its last few messages.
  }
}

export interface Noted {
  title: string;
  correct: boolean;
  ranOn?: "device" | "cloud";
}

/**
 * After a Quiz me or Check my work turn: ask for a structured verdict, then write the same `answered` events Practice writes
 * (a wrong answer becomes a card). Never throws: a verdict that cannot be read or run just means nothing is recorded.
 */
async function recordVerdicts(input: { courseId: string | null; uid: string; deps: ReturnType<typeof useStudyDeps>; asked: string; answer: string; reply: string }): Promise<Noted[]> {
  const kernel = trackedKernel();
  if (!kernel) return [];
  try {
    const rows = input.courseId ? await db.packs.where("courseId").equals(input.courseId).toArray() : await db.packs.toArray();
    const packs = rows.flatMap((r) => {
      const p = PackSchema.safeParse(r.pack);
      return p.success ? [p.data] : [];
    });
    const concepts = candidateConcepts(packs, `${input.asked} ${input.answer} ${input.reply}`);
    if (concepts.length === 0) return [];
    const result = await runStructured(kernel, verdictTask({ asked: input.asked, answer: input.answer, reply: input.reply, concepts }), VerdictSchema, { escalate: false });
    if (result.status !== "done") return [];
    const target = result.runs[result.runs.length - 1]?.trace.target;
    const ranOn = target === "device" || target === "cloud" ? target : undefined;
    const noted: Noted[] = [];
    for (const v of resolveVerdicts(result.value, concepts, ranOn)) {
      const packKey = packKeyFor(input.uid, v.pack.id);
      const state = await loadStudyState(packKey, input.deps);
      const event = verdictEvent(v, state, packKey, ranOn);
      if (!event) continue;
      await recordStudyEvent(event, state, { deps: input.deps });
      noted.push({ title: v.title, correct: v.correct, ranOn });
    }
    return noted;
  } catch {
    return [];
  }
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
