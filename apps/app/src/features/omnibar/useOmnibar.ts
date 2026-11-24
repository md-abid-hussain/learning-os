import { useCallback, useState } from "react";
import { useNavigate } from "react-router";
import { classifyIntent, type Intent } from "@/data/intent";
import { db, setKv } from "@/data/db";
import { useCourses } from "@/data/hooks";
import { getRuntimeState, trackedKernel } from "@/kernel/runtime";
import { useKernelRun } from "@/kernel/useKernelRun";
import { runStructured } from "@learning-os/kernel";
import { askTask, importTask, IntentReplySchema, intentTask } from "./engine";

export type OmnibarPhase = "idle" | "classifying" | "preview" | "running";

export interface OmnibarState {
  phase: OmnibarPhase;
  text: string;
  intent: Intent;
  reason: string;
  /** Whether the device model helped decide (so the preview can say so). */
  byDevice: boolean;
}

const IDLE: OmnibarState = { phase: "idle", text: "", intent: "ask", reason: "", byDevice: false };

/** The key the syllabus flow (P3) reads the pasted text from. */
export const SYLLABUS_DRAFT_KEY = "draft.syllabus";

/**
 * The omnibar's behaviour (product-spec §3.1): rules first, the device model only for text the rules cannot place, a
 * preview the learner confirms for anything that is not a plain question, then the work, streamed with its route chip.
 */
export function useOmnibar() {
  const [state, setState] = useState<OmnibarState>(IDLE);
  const run = useKernelRun();
  const courses = useCourses() ?? [];
  const navigate = useNavigate();

  const start = useCallback(
    async (text: string, intent: Intent) => {
      if (intent === "syllabus") {
        await setKv(SYLLABUS_DRAFT_KEY, text, db);
        setState(IDLE);
        navigate("/course/new");
        return;
      }
      setState((s) => ({ ...s, phase: "running", text, intent }));
      if (intent === "import") await run.run(importTask(text.trim()));
      else await run.run(askTask(text, courses, intent === "command"));
    },
    [courses, navigate, run],
  );

  const submit = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      const rules = classifyIntent(text);
      if (!rules) return;
      run.reset();
      if (rules.intent === "ask" && rules.confident) {
        setState({ phase: "running", text, intent: "ask", reason: rules.reason, byDevice: false });
        await start(text, "ask");
        return;
      }
      let intent = rules.intent;
      let reason = rules.reason;
      let byDevice = false;
      if (!rules.confident && getRuntimeState().device === "ready") {
        setState({ phase: "classifying", text, intent, reason, byDevice });
        try {
          const kernel = trackedKernel();
          const result = kernel ? await runStructured(kernel, intentTask(text), IntentReplySchema, { escalate: false }) : null;
          if (result?.status === "done") {
            intent = result.value.intent;
            reason = "Read on this device";
            byDevice = true;
          }
        } catch {
          // The model could not place it: the rules' guess stands and the learner can change it in the preview.
        }
      }
      if (intent === "ask" && byDevice) {
        await start(text, "ask");
        return;
      }
      setState({ phase: "preview", text, intent, reason, byDevice });
    },
    [run, start],
  );

  const choose = useCallback((intent: Intent) => setState((s) => ({ ...s, intent, reason: "You chose this" })), []);
  const confirm = useCallback(() => void start(state.text, state.intent), [start, state.intent, state.text]);
  const reset = useCallback(() => {
    run.reset();
    setState(IDLE);
  }, [run]);

  return { state, answer: run.state, submit, choose, confirm, reset, stop: run.stop };
}
