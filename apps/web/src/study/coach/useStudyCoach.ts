import { useCallback, useEffect, useRef, useState } from "react";
import { KernelError, type AgentResult, type AgentStep, type RejectCode } from "@learning-os/kernel";
import type { PackState } from "@learning-os/learner-model";
import type { Pack } from "@learning-os/schema";
import { getKernel } from "@/ai/runtime";
import { runCoach } from "./coach";
import type { SaveProposal } from "./tools";

export type CoachStatus = "idle" | "running" | "done" | "stopped" | "failed";

export interface CoachState {
  status: CoachStatus;
  steps: AgentStep[];
  /** The note the coach is asking to save, while it waits for the learner. */
  proposal: SaveProposal | null;
  result: AgentResult | null;
  /** Why the Kernel would not run it (offline, device-only workspace, allowance used up). */
  rejected: RejectCode | null;
}

const IDLE: CoachState = { status: "idle", steps: [], proposal: null, result: null, rejected: null };

export interface UseStudyCoachOptions {
  pack: Pack;
  /** The current learner state. Read at each call of `learner_progress`. */
  state: PackState;
  /** Write a confirmed note. */
  save(proposal: SaveProposal): Promise<void>;
}

/**
 * Runs the study coach and holds what the panel shows. Saving waits for the learner: `answer(true)` resolves the pending
 * proposal and the agent's `save_to_library` call writes it; `answer(false)`, leaving the page or stopping resolves it false.
 */
export function useStudyCoach({ pack, state, save }: UseStudyCoachOptions) {
  const [ui, setUi] = useState<CoachState>(IDLE);
  const latest = useRef(state);
  latest.current = state;
  const saveRef = useRef(save);
  saveRef.current = save;
  const controller = useRef<AbortController | null>(null);
  const pending = useRef<((yes: boolean) => void) | null>(null);

  const settle = useCallback((yes: boolean) => {
    const resolve = pending.current;
    pending.current = null;
    resolve?.(yes);
    setUi((now) => (now.proposal ? { ...now, proposal: null } : now));
  }, []);

  const stop = useCallback(() => {
    controller.current?.abort();
    settle(false);
  }, [settle]);

  useEffect(
    () => () => {
      controller.current?.abort();
      pending.current?.(false);
    },
    [],
  );

  const ask = useCallback(
    async (question: string) => {
      const kernel = getKernel();
      if (!kernel) return;
      controller.current?.abort();
      pending.current?.(false);
      const abort = new AbortController();
      controller.current = abort;
      const mine = () => controller.current === abort;
      setUi({ ...IDLE, status: "running" });
      const result = await runCoach({
        kernel,
        pack,
        state: () => latest.current,
        question,
        signal: abort.signal,
        onStep: (step) => mine() && setUi((now) => ({ ...now, steps: [...now.steps, step] })),
        confirm: (proposal, signal) =>
          new Promise<boolean>((resolve) => {
            if (!mine() || signal?.aborted) return resolve(false);
            pending.current = resolve;
            setUi((now) => ({ ...now, proposal }));
          }),
        save: (proposal) => saveRef.current(proposal),
      });
      if (!mine()) return;
      pending.current = null;
      if (result.status === "aborted") {
        setUi((now) => ({ ...now, status: "stopped", proposal: null, result }));
      } else if (result.status === "failed") {
        setUi((now) => ({ ...now, status: "failed", proposal: null, result, rejected: result.error instanceof KernelError ? result.error.code : null }));
      } else {
        setUi((now) => ({ ...now, status: "done", proposal: null, result }));
      }
    },
    [pack],
  );

  return { ui, ask, stop, answer: settle, reset: useCallback(() => setUi(IDLE), []) };
}
