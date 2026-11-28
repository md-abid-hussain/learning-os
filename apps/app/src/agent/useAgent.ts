import type { Proposal, ThreadSurface } from "@learning-os/schema";
import { useLiveQuery } from "dexie-react-hooks";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { db } from "@/data/db";
import { askAgent } from "./ask";
import { createThread, deleteThread, recentThreads, setProposalOutcome, threadMessages, type StoredMessage } from "./history";
import { endRun, liveRun, stopRun, useLiveRun } from "./live";
import { approveProposal } from "./proposals";
import type { AgentScope } from "./tools";

export interface UseAgentOptions {
  courseTitle?: string;
  /** Extra instructions for every question (the Tutor's mode). */
  extra?: string;
  /** Keep the open thread across visits to the screen (default true). */
  remember?: boolean;
}

const openKey = (surface: ThreadSurface, scopeKey: string) => `agent.open.${surface}.${scopeKey}`;

/**
 * The study agent on one screen (plan 3.3): ask, see steps and the answer stream in, approve or dismiss proposal cards, and
 * reopen saved threads. Threads are saved per surface; the open one is remembered for this tab, so leaving the screen and
 * coming back shows the same conversation, still streaming if it was.
 */
export function useAgent(surface: ThreadSurface, scope: AgentScope, options: UseAgentOptions = {}) {
  const navigate = useNavigate();
  const scopeKey = `${scope.courseId ?? "all"}`;
  const remember = options.remember ?? true;
  const [threadId, setThreadId] = useState<string | null>(() => (remember ? sessionStorage.getItem(openKey(surface, scopeKey)) : null));
  // Another scope (the Tutor opened on another course) opens that scope's own thread, not the previous one.
  const [shownScope, setShownScope] = useState(scopeKey);
  if (shownScope !== scopeKey) {
    setShownScope(scopeKey);
    setThreadId(remember ? sessionStorage.getItem(openKey(surface, scopeKey)) : null);
  }
  const scopeJson = JSON.stringify(scope);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stableScope = useMemo(() => scope, [scopeJson]);

  useEffect(() => {
    if (!remember) return;
    if (threadId) sessionStorage.setItem(openKey(surface, scopeKey), threadId);
    else sessionStorage.removeItem(openKey(surface, scopeKey));
  }, [threadId, surface, scopeKey, remember]);

  // Keyed by id: until the query for a new id resolves, the hook still holds the previous id's answer.
  const found = useLiveQuery(async () => (threadId ? { id: threadId, row: (await db.threads.get(threadId)) ?? null } : null), [threadId]);
  const thread = found && found.id === threadId ? found.row : undefined;
  const listed = useLiveQuery(async () => ({ id: threadId, rows: threadId ? await threadMessages(threadId) : [] }), [threadId]);
  const messages = listed && listed.id === threadId ? listed.rows : [];
  const recent = useLiveQuery(() => recentThreads(surface, 20), [surface]) ?? [];
  const live = useLiveRun(threadId);
  // A remembered thread that was deleted elsewhere: start fresh.
  useEffect(() => {
    if (thread === null && threadId && !liveRun(threadId)) setThreadId(null);
  }, [thread, threadId]);

  const ask = useCallback(
    async (question: string, retry = false) => {
      if (!question.trim()) return;
      let id = threadId;
      if (!id) {
        id = (await createThread(surface, question, stableScope.courseId ?? null)).id;
        setThreadId(id);
      }
      const asked = await askAgent({ surface, scope: stableScope, question, threadId: id, courseTitle: options.courseTitle, extra: options.extra, retry });
      setThreadId(asked.threadId);
      if (asked.navigate) navigate(asked.navigate);
    },
    [surface, stableScope, threadId, options.courseTitle, options.extra, navigate],
  );

  const decide = useCallback(
    async (message: StoredMessage, proposal: Proposal, choice: "approve" | "dismiss", edited?: Proposal, silent = false) => {
      if (choice === "dismiss") return setProposalOutcome(message.id, proposal.id, "dismissed");
      try {
        const done = await approveProposal(edited ?? proposal, message.refs ?? [], stableScope.courseId ?? null);
        await setProposalOutcome(message.id, proposal.id, edited ? "edited" : "approved", edited ?? {});
        if (!silent) toast.success(done.done);
        if (done.navigate) navigate(done.navigate);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "That did not work.");
      }
    },
    [stableScope.courseId, navigate],
  );

  return {
    threadId,
    thread: thread ?? null,
    messages,
    live,
    busy: Boolean(live && !live.error),
    recent,
    ask,
    retry: () => (live?.error ? ask(live.question, true) : Promise.resolve()),
    dismissError: () => threadId && endRun(threadId),
    stop: () => threadId && stopRun(threadId),
    open: (id: string | null) => setThreadId(id),
    newThread: () => setThreadId(null),
    remove: async (id: string) => {
      await deleteThread(id);
      if (id === threadId) setThreadId(null);
    },
    decide,
  };
}

export type AgentController = ReturnType<typeof useAgent>;
