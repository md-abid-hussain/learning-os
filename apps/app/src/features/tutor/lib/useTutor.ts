import { isFallback } from "@/kernel/fallbackNote";
import { friendlyError, isCloudRefusal } from "@/jobs/labels";
import { runStructured, type Trace, type TutorMode } from "@learning-os/kernel";
import { weakConcepts } from "@learning-os/learner-model";
import { PackSchema, parseVisualEnvelope, type Message, type Thread } from "@learning-os/schema";
import { useLiveQuery } from "dexie-react-hooks";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { runStudyAgent } from "@/agent/run";
import { deviceAnswerNow } from "@/agent/device";
import type { LiveStep } from "@/agent/live";
import { languageName } from "@/lib/language";
import { saveSearchEntry } from "@/components/SearchSuggestions";
import { db } from "@/data/db";
import { labelPassages, readCitations, type Sent } from "@/features/library/lib/ask";
import { rerankingRetriever } from "@/features/library/lib/retriever";
import { loadStudyState } from "@/features/study/lib/learner";
import { packKeyFor } from "@/features/study/lib/store";
import { useStudyDeps, useUid } from "@/features/study/lib/useStudyDeps";
import { getEnv, runOtherWay, runTask, trackedKernel, useRuntime } from "@/kernel/runtime";
import { courseOutline, indexMaterial, loadMaterial, pinChoices } from "./material";
import { retrieveForTurn } from "./retrieve";
import { splitGeneral } from "@/agent/general";
import { buildTurnTask, cannotRunReason, MODE_INFO, planTurn, recentHistory, visualTask, VisualAnswerSchema, type VisualKind } from "./turn";
import { contextFor, DEVICE_COULD_NOT, isBadReply, isEcho } from "./echo";
import { deviceSizedTurn, ranWholeOnDevice, retrieveCount, retrievesPassages } from "./replan";
import { detectConfidently } from "@/lib/language";
import { cleanSummary, planSummary, summaryKey, summaryTask, uncovered } from "./summary";
import { voidEvents } from "@/features/study/lib/learner";
import { isAnswerTurn } from "./verdict";
import { clearMarks, loadMarks, saveMarks } from "./marks";
import { recordVerdicts, type Noted } from "./verdictRun";

export type StoredMessage = Message & { threadId: string; taskId?: string };

export type Pending =
  | { phase: "searching" }
  | { phase: "answering"; target: "device" | "cloud"; text: string; sources: number; fellBack?: boolean; /** The study agent's live steps, when the turn runs on the agent. */ steps?: LiveStep[] }
  | { phase: "failed"; reason: string; /** The cloud did not do it: the page shows the shared unreachable state. */ cloud?: boolean };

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
  const navigate = useNavigate();
  const uid = useUid();
  const messages = useLiveQuery(async () => (await db.messages.where("threadId").equals(threadId).sortBy("createdAt")) as StoredMessage[], [threadId]);
  // `null` once loaded with no saved thread, `undefined` while loading: the mode pills wait for it, so they never flash the default.
  const thread = useLiveQuery(async () => (await db.threads.get(threadId)) ?? null, [threadId]);
  const pinned = useMemo(() => thread?.scope.sourceIds ?? [], [thread?.scope.sourceIds]);
  const choices = useLiveQuery(() => pinChoices(courseId), [courseId]);
  const titles = useLiveQuery(async () => (await loadMaterial(courseId)).titles, [courseId]);
  const [pending, setPending] = useState<Pending | null>(null);
  // Answer first by default (C9), and the web on "auto": the agent searches it when the course does not cover the question (C4).
  const [mode, setModeState] = useState<TutorMode>("explain");
  // The web needs the cloud: with "Prefer this device" chosen it starts off (MD-511); the learner can still turn it on.
  const { routePref } = useRuntime();
  const [web, setWeb] = useState(() => routePref !== "device");
  /** What the last Quiz me / Check my work answer wrote to the learner's progress, shown under that message. */
  const [recorded, setRecorded] = useState<{ messageId: string; items: Noted[] } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const turn = useRef(0);
  /** Verdicts still running. A slow device verdict finishes after the learner has answered again; only leaving the page ends it. */
  const verdicts = useRef(new Set<AbortController>());
  // Leaving the page ends whatever is still running for this thread, including a verdict.
  useEffect(() => {
    setRecorded(null);
    // The marks of the last answer come back with the thread, and so does what was taken back.
    let live = true;
    void loadMarks(threadId, deps).then((marks) => live && marks && setRecorded(marks), () => {});
    return () => {
      live = false;
      abort.current?.abort();
      for (const controller of verdicts.current) controller.abort();
      verdicts.current.clear();
    };
  }, [threadId]); // eslint-disable-line react-hooks/exhaustive-deps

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
  // Choosing "Prefer this device" turns the web off, once, at the moment it is chosen.
  const lastPref = useRef(routePref);
  useEffect(() => {
    // Saved only into a thread that exists: no empty thread row is written for a Tutor nobody has asked yet.
    if (routePref === "device" && lastPref.current !== "device" && web) {
      if (thread) toggleWeb(false);
      else setWeb(false);
    }
    lastPref.current = routePref;
  }, [routePref]); // eslint-disable-line react-hooks/exhaustive-deps

  /** "Not right? Undo": take one automatic mark back (and the card a miss made) and show that it is undone. */
  const undo = async (index: number): Promise<boolean> => {
    const item = recorded?.items[index];
    if (!recorded || !item || item.undone) return false;
    try {
      await voidEvents(item.packKey, [{ id: item.eventId, conceptId: item.conceptId, ts: item.ts }], { deps });
    } catch {
      return false;
    }
    // The log now holds the void, so the label is true after a reload too; the stored note itself needs no change.
    setRecorded((r) => (r && r.messageId === recorded.messageId ? { ...r, items: r.items.map((it, i) => (i === index ? { ...it, undone: true } : it)) } : r));
    return true;
  };

  const setPinned = (ids: string[]) => void saveThread({ scope: { course: true, sourceIds: ids, web } });

  const send = useCallback(
    async (text: string, as?: TutorMode) => {
      // A turn can ask in another mode than the one chosen ("Quiz me on this"), which then becomes the thread's mode.
      const turnMode = as ?? mode;
      if (as && as !== mode) setMode(as);
      const question = text.trim();
      if (!question || pending?.phase === "searching" || pending?.phase === "answering") return;
      // A new message ends the previous turn if it is still running. Its verdict is not part of it: that finishes on its own.
      abort.current?.abort();
      const myTurn = ++turn.current;
      const controller = new AbortController();
      abort.current = controller;
      setRecorded(null);
      void clearMarks(threadId);
      const history = (await db.messages.where("threadId").equals(threadId).sortBy("createdAt")) as StoredMessage[];
      await db.messages.put({ id: newId("m"), threadId, role: "user", text: question, blocks: [], citations: [], createdAt: Date.now() });
      setPending({ phase: "searching" });
      const afterAnswer = (messageId: string, reply: string) => {
        if (isAnswerTurn(turnMode, history, question) && !controller.signal.aborted) {
          const asked = [...history].reverse().find((m) => m.role === "tutor")?.text ?? "";
          // Detached: its own controller, ended only when the learner leaves this thread.
          const own = new AbortController();
          verdicts.current.add(own);
          void recordVerdicts({ kernel: trackedKernel(), courseId, uid, deps, asked, answer: question, reply, signal: own.signal })
            .then((noted) => {
              // A newer message may have been sent while this ran: the note is shown only for the latest turn (the marks are written either way).
              if (noted.length > 0 && turn.current === myTurn && !own.signal.aborted) {
                setRecorded({ messageId, items: noted });
                void saveMarks(threadId, { messageId, items: noted });
              }
            })
            .finally(() => verdicts.current.delete(own));
        }
        if (!controller.signal.aborted) void summarise(threadId);
      };
      try {
        const covered = ((await db.kv.get(summaryKey(threadId)))?.value as number | undefined) ?? 0;
        const summary = (await db.threads.get(threadId))?.summary ?? "";
        // The answer is in the language of the question when that is plainly not English, else the course's language.
        const course = courseId ? await db.courses.get(courseId) : undefined;
        // Only a plain message decides it (a formula-heavy line with a few words in it does not: the course keeps its language).
        const language = detectConfidently(question) ?? course?.course?.language ?? "en";
        // Online, the turn is the study agent with this course as its scope (plan 3.4 Tutor). Offline, or with device only on,
        // the device path below runs exactly as before.
        const agentKernel = trackedKernel();
        if (!deviceAnswerNow() && agentKernel) {
          const weakNow = turnMode === "quiz" ? await weakTitles(courseId, deps, uid) : [];
          const extra = [
            `Tutor mode: ${MODE_INFO[turnMode].label}. ${MODE_INFO[turnMode].instruction}`,
            language !== "en" ? `Write your whole answer in ${languageName(language)}.` : "",
            weakNow.length ? `Concepts the learner finds hard: ${weakNow.join(", ")}.` : "",
            summary ? `Earlier in this conversation (summary): ${summary.slice(0, 1200)}` : "",
          ]
            .filter(Boolean)
            .join("\n");
          setPending({ phase: "answering", target: "cloud", text: "", sources: 0, steps: [] });
          const outline = await courseOutline(courseId);
          const answer = await runStudyAgent({
            question,
            surface: "tutor",
            scope: { courseId, sourceIds: pinned, web: web ? "auto" : "off" },
            kernel: agentKernel,
            history: recentHistory(history, 8).map((m) => ({ role: m.role, text: m.text })),
            courseTitle: course?.title,
            ...(outline ? { outline } : {}),
            extra,
            signal: controller.signal,
            onEvent: (event) =>
              setPending((p) => {
                if (p?.phase !== "answering") return p;
                if (event.type === "text") return { ...p, text: event.text };
                if (event.type === "step-start") return { ...p, steps: [...(p.steps ?? []), { key: event.key, label: event.label }] };
                return { ...p, steps: (p.steps ?? []).map((st) => (st.key === event.key ? { ...st, done: event.step } : st)) };
              }),
          });
          if (answer.status === "stopped") return setPending(null);
          if (answer.status === "failed" && !answer.text) return setPending({ phase: "failed", reason: "The answer did not come through. Check your connection and try again.", cloud: true });
          const messageId = newId("m");
          if (answer.searchEntry) await saveSearchEntry(messageId, answer.searchEntry);
          const reply = answer.text || (answer.proposals.length ? "" : "I could not finish that in the steps I have. Ask a narrower question.");
          await db.messages.put({
            id: messageId,
            threadId,
            role: "tutor",
            text: reply,
            blocks: [],
            citations: [],
            steps: answer.steps.slice(-40),
            refs: answer.refs.slice(0, 40),
            proposals: answer.proposals.slice(0, 10),
            ...(answer.general ? { offMaterial: true } : {}),
            trace: { target: "cloud", reason: "agent", latencyMs: answer.latencyMs },
            createdAt: Date.now(),
          });
          await saveThread({ messageCount: history.length + 2, updatedAt: Date.now(), title: thread?.title ?? question.slice(0, 80) });
          setPending(null);
          if (answer.opens.length) navigate(answer.opens[answer.opens.length - 1]!.route);
          afterAnswer(messageId, reply);
          return;
        }
        // The web needs the cloud: offline, or with the daily allowance used up, this turn runs without it so the device can
        // answer (MD-511). With it, the plan wanted grounding, the cloud was refused, and a ready device never ran.
        const runEnv = getEnv();
        const webNow = web && runEnv.online && !runEnv.cloudBudgetExhausted;
        // Nothing to run it on (offline with no on-device model, say): say so now, before any reading or retrieval.
        const early = cannotRunReason(planTurn({ env: runEnv, mode: turnMode, web: webNow, question, scopeTokens: 0, passageCount: 0, threadTokens: 0, language }), getEnv(), language);
        if (early) return setPending({ phase: "failed", reason: early });
        const material = await loadMaterial(courseId, pinned);
        await indexMaterial(material);
        const plan = planTurn({
          env: getEnv(),
          mode: turnMode,
          web: webNow,
          question,
          scopeTokens: material.tokens,
          passageCount: material.passages.length,
          // What the device would carry: the summary and the messages it does not cover, not the whole thread.
          threadTokens: Math.ceil(uncovered(history, covered).reduce((n, m) => n + m.text.length, 0) / 4),
          summaryTokens: Math.ceil(summary.length / 4),
          // A device turn carries the last two exchanges and the course card: the planner counts both (MD-511).
          recentTokens: Math.ceil(recentHistory(history, 2).reduce((n, m) => n + Math.min(m.text.length, 1200), 0) / 4),
          cardTokens: material.card?.tokens ?? 0,
          language,
        });
        const device = plan.target === "device";
        // The question and its expansion in the course's words, merged by rank, then one rerank (MD-511).
        const retriever = rerankingRetriever(trackedKernel(), material.vocabulary);
        // Whole course for a cloud turn that can take it (no ranking, more accurate for broad questions); a few retrieved passages otherwise.
        let chosen = material.passages;
        const retrieved = retrievesPassages(plan.shape, turnMode, webNow);
        // A whole-course plan that still retrieves (web on, Check my work) plans no passage count: it takes the cloud's, not one.
        if (retrieved) chosen = await retrieveForTurn({ question, material, k: retrieveCount(plan), retriever, signal: controller.signal });
        else chosen = material.passages.slice(0, 200);
        let sent: Sent[] = labelPassages(chosen, new Map([...material.titles].map(([id, title]) => [id, { id, title }])));
        const weak = turnMode === "quiz" ? await weakTitles(courseId, deps, uid) : [];
        // The course card, in every prompt: "what is this course about" is answered from it, not from whatever a search returned.
        const outline = material.card?.text ?? "";
        const task = buildTurnTask({
          mode: turnMode,
          question,
          courseTitle: course?.title ?? null,
          outline,
          sent,
          history: recentHistory(history, plan.target === "cloud" ? 8 : 2).map((m) => ({ role: m.role, text: m.text })),
          weak,
          web: webNow,
          // The planner drops the summary from a device turn that would not fit with it.
          summary: device && !plan.includeSummary ? "" : summary,
          language,
          ...(device ? { sizing: "device" as const } : {}),
        });
        setPending({ phase: "answering", target: plan.target ?? "cloud", text: "", sources: sent.length });
        const onChunk = (chunk: string) => setPending((p) => (p?.phase === "answering" ? { ...p, text: p.text + chunk } : p));
        const onWait = (wait: Parameters<typeof isFallback>[0]) => !controller.signal.aborted && isFallback(wait) && setPending((p) => (p?.phase === "answering" ? { ...p, target: "device", fellBack: true } : p));
        let result = await runTask({ ...task, signal: controller.signal, onWait }, onChunk);
        if (result.status !== "done") {
          setPending({ phase: "failed", reason: "You are offline and this needs the cloud. Ask again when you are back online." });
          return;
        }
        // The whole course went to the cloud, which could not take it, and the device answered with it: if that answer is unusable, ask the device again with a prompt it can hold (no cloud retry: the cloud already failed).
        if (ranWholeOnDevice(retrieved ? "retrieve" : "whole", result.trace.target) && isBadReply(result.text, question, contextFor(result.text, sent))) {
          const smaller = await deviceSizedTurn({
            turn: { mode: turnMode, question, courseTitle: course?.title ?? null, outline, weak, web: webNow, summary, language },
            history: history.map((m) => ({ role: m.role, text: m.text })),
            titles: material.titles,
            search: (q, k) => retrieveForTurn({ question: q, material, k, retriever, signal: controller.signal }),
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
        else if (isBadReply(result.text, question, contextFor(result.text, sent)) && result.trace.target === "device") {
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
        const unusable = result.trace.target === "device" ? isBadReply(result.text, question, contextFor(result.text, sent)) : isEcho(result.text, question);
        if (unusable) {
          setPending({ phase: "failed", reason: DEVICE_COULD_NOT });
          return;
        }
        const marked = splitGeneral(result.text);
        const checked = readCitations(marked.text, sent);
        const citations = webNow && (result.groundingSources?.length ?? 0) > 0 ? [...checked.citations.map(({ passageId, sourceId, quote }) => ({ passageId, sourceId, quote })), ...webCitations(result.groundingSources ?? [])] : checked.citations.map(({ passageId, sourceId, quote }) => ({ passageId, sourceId, quote }));
        const t = result.trace;
        const messageId = newId("m");
        if (webNow) await saveSearchEntry(messageId, result.searchEntryPoint);
        await db.messages.put({
          id: messageId,
          threadId,
          taskId: t.taskId,
          role: "tutor",
          text: checked.text,
          blocks: [],
          citations,
          partlyUnverified: webNow ? undefined : checked.partlyUnverified || undefined,
          ...(marked.general ? { offMaterial: true } : {}),
          trace: { target: t.target, reason: t.reason, passageCount: sent.length, sourceTitles: [...new Set(sent.map((s) => s.source.title))].slice(0, 10), latencyMs: t.latencyMs },
          createdAt: Date.now(),
        });
        await saveThread({ messageCount: history.length + 2, updatedAt: Date.now(), title: thread?.title ?? question.slice(0, 80) });
        setPending(null);
        afterAnswer(messageId, checked.text);
      } catch (error) {
        if (controller.signal.aborted) return setPending(null);
        const text = error instanceof Error ? error.message : "";
        setPending({ phase: "failed", reason: text ? friendlyError(text) : "That did not work.", ...(isCloudRefusal(text) ? { cloud: true } : {}) });
      }
    },
    [courseId, deps, mode, pending, pinned, saveThread, thread?.title, threadId, uid, web, navigate],
  );

  /** Turn an answer into one visual (a second, schema-constrained call: tools and a response schema cannot share one request). */
  const visualize = useCallback(
    async (message: StoredMessage, kind: VisualKind): Promise<"ok" | "failed"> => {
      const kernel = trackedKernel();
      if (!kernel) return "failed";
      const question = [...(await db.messages.where("threadId").equals(threadId).sortBy("createdAt"))].reverse().find((m) => m.role === "user" && m.createdAt <= message.createdAt)?.text ?? "";
      try {
        const result = await runStructured(kernel, visualTask(kind, message.text, question), VisualAnswerSchema, { escalate: true });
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
    // A verdict still running for this thread must not write its marks back after the clear.
    for (const controller of verdicts.current) controller.abort();
    verdicts.current.clear();
    await clearMarks(threadId);
    setRecorded(null);
    setPending(null);
  }, [threadId]);

  const runOther = useCallback((message: StoredMessage, onChunk: (t: string) => void) => (message.taskId && message.trace ? runOtherWay({ taskId: message.taskId, target: message.trace.target } as Trace, onChunk) : Promise.resolve(null)), []);

  return useMemo(() => ({ messages: messages ?? [], loaded: messages !== undefined, modeReady: thread !== undefined, titles: titles ?? new Map<string, string>(), pending, mode, setMode, web, toggleWeb, send, stop, clear, visualize, runOther, recorded, undo, pinned, setPinned, choices: choices ?? [] }), [messages, titles, pending, mode, thread, web, send, clear, visualize, runOther, recorded, undo, pinned, choices]); // eslint-disable-line react-hooks/exhaustive-deps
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
