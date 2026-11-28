import type { ThreadSurface } from "@learning-os/schema";
import { getEnv, trackedKernel } from "@/kernel/runtime";
import { answerOnDevice, deviceAnswerNow } from "./device";
import { appendMessage, createThread, threadMessages } from "./history";
import { endRun, startRun, updateRun } from "./live";
import { runStudyAgent } from "./run";
import type { AgentScope } from "./tools";

export interface AskOptions {
  surface: ThreadSurface;
  scope: AgentScope;
  question: string;
  /** Continue this thread; a new one is made otherwise. */
  threadId?: string | null;
  courseTitle?: string;
  /** Extra instructions (the Tutor's mode). */
  extra?: string;
  /** Run the last question of the thread again (after a failure), without adding it a second time. */
  retry?: boolean;
}

export interface Asked {
  threadId: string;
  /** Where the agent asked to go, when it opened a page. */
  navigate?: string;
}

const FAILED = "The answer did not come through. Check your connection and try again.";

/**
 * Ask the study agent and save both sides of the exchange in the thread. Online it runs the agent in the cloud; offline (or
 * with device only on) it answers on this device from the scope's units and sources, and says so. The live state is in
 * `live.ts`, so the run carries on if the screen that started it goes away.
 */
export async function askAgent(o: AskOptions): Promise<Asked> {
  const question = o.question.trim();
  const threadId = o.threadId ?? (await createThread(o.surface, question, o.scope.courseId ?? null)).id;
  const prior = await threadMessages(threadId);
  if (!o.retry) await appendMessage(threadId, { role: "user", text: question });
  const history = (o.retry ? prior.slice(0, -1) : prior).map((m) => ({ role: m.role, text: m.text }));
  const controller = new AbortController();
  const device = deviceAnswerNow();
  const kernel = trackedKernel();
  const live = startRun({ threadId, question, where: device || !kernel ? "device" : "cloud", controller });
  // Whatever fails (reading the scope, saving), the run ends and says so: it never stays busy with no way out.
  try {

    if (device || !kernel) {
      updateRun(threadId, () => ({ steps: [{ key: "device", label: "Searching your units and sources on this device…" }] }));
      const answer = await answerOnDevice(question, o.scope, (text) => updateRun(threadId, () => ({ text })), controller.signal);
      if (answer.status === "stopped") {
        endRun(threadId, live);
        return { threadId };
      }
      const text =
        answer.status === "done"
          ? answer.text
          : answer.status === "nothing"
            ? getEnv().cloudBudgetExhausted && getEnv().online
              ? "Nothing in your units or sources on this device matches that, and cloud answers are paused for today."
              : "Nothing in your units or sources on this device matches that. Online, I can search the web for it."
            : answer.status === "unavailable"
              ? answer.why === "allowance"
                ? "Cloud answers are paused for today, and this browser has no on-device model to answer with."
                : "You are offline, and this browser has no on-device model to answer with. Ask again when you are back online."
              : "This device could not answer that. Online, I can search more widely.";
      await appendMessage(threadId, {
        role: "tutor",
        text,
        refs: answer.refs,
        steps: [
          answer.status === "done"
            ? { tool: "device", label: `Answered on this device from ${answer.passages} ${answer.passages === 1 ? "passage" : "passages"}`, outcome: "ok" }
            : answer.passages
              ? { tool: "device", label: `Found ${answer.passages} ${answer.passages === 1 ? "passage" : "passages"} on this device; no model to answer from them`, outcome: "error" }
              : { tool: "device", label: "Searched your units and sources on this device", outcome: "ok" },
        ],
        trace: { target: "device", reason: "device-answer" },
      });
      endRun(threadId, live);
      return { threadId };
    }

    const result = await runStudyAgent({
      question,
      surface: o.surface,
      scope: o.scope,
      kernel,
      history,
      courseTitle: o.courseTitle,
      extra: o.extra,
      signal: controller.signal,
      onEvent: (event) =>
        updateRun(threadId, (run) => {
          if (event.type === "text") return { text: event.text };
          if (event.type === "step-start") return { steps: [...run.steps, { key: event.key, label: event.label }] };
          return { steps: run.steps.map((s) => (s.key === event.key ? { ...s, done: event.step } : s)) };
        }),
    });

    if (result.status === "stopped") {
      endRun(threadId, live);
      return { threadId };
    }
    if (result.status === "failed" && !result.text) {
      updateRun(threadId, () => ({ error: FAILED }));
      return { threadId };
    }
    const text =
      result.text ||
      (result.proposals.length
        ? ""
        : result.opens.length
          ? `Opened ${result.opens[result.opens.length - 1]!.label}.`
          : "I could not finish that in the steps I have. Ask a narrower question, or ask me to continue.");
    await appendMessage(threadId, {
      role: "tutor",
      text,
      refs: result.refs,
      steps: result.steps,
      proposals: result.proposals,
      searchEntry: result.searchEntry,
      ...(result.general ? { offMaterial: true } : {}),
      trace: { target: "cloud", reason: "agent", latencyMs: result.latencyMs },
    });
    endRun(threadId, live);
    const open = result.opens[result.opens.length - 1];
    return { threadId, ...(open ? { navigate: open.route } : {}) };
  } catch {
    if (controller.signal.aborted) endRun(threadId, live);
    else updateRun(threadId, () => ({ error: FAILED }));
    return { threadId };
  }
}
