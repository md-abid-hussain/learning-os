import type { CloudNeed, TaskKind, Trace } from "@learning-os/kernel";
import type { RouteState } from "@/components/ui/route-chip";
import type { RuntimeState } from "@/kernel/runtime";

/** Plain-language names of what a cloud-only feature needed (trace.needs). */
const NEED_WORDS: Partial<Record<CloudNeed, string>> = {
  pdf: "read a PDF",
  audio: "take audio",
  speech: "make speech",
  video: "take video",
  "tools.search": "search the web",
  grounding: "search the web",
  "url-context": "read a web page",
  "tools.code": "run code",
  "tools.functions": "use tools",
  "long-output": "write a long answer",
  "whole-context": "read the whole course",
  live: "hold a live voice session",
  chat: "keep a long conversation",
  deep: "think longer",
  "learner-chose-cloud": "do what you asked for in the cloud",
  "non-english": "answer in your language",
};

export function needsPhrase(needs: readonly CloudNeed[] | undefined): string | null {
  const words = [...new Set((needs ?? []).map((n) => NEED_WORDS[n]).filter((w): w is string => Boolean(w)))];
  if (words.length === 0) return null;
  return words.length === 1 ? words[0]! : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

/** The reason a call ran where it did, in a sentence a learner can read (design-direction §6, product-spec §3.8). */
export function reasonSentence(trace: Pick<Trace, "target" | "reason" | "needs" | "retries" | "cloudTier">): string {
  const base = baseReasonSentence(trace);
  const fast = trace.cloudTier === "fast" ? " Built on the fast model because the main one was busy." : "";
  return trace.retries ? `${base}${fast} ${retriedPhrase(trace.retries)}` : `${base}${fast}`;
}

/** "Retried 2×, after waiting 9 s." The cloud was busy; the Kernel waited and asked again. */
export function retriedPhrase(retries: { count: number; waitedMs: number }): string {
  const wait = retries.waitedMs >= 1000 ? `, after waiting ${Math.round(retries.waitedMs / 1000)} s` : "";
  return `Retried ${retries.count}×${wait}.`;
}

/** Reasons that plan a cloud run: if the call still ended on the device, the cloud could not be used, and the sentence must not say it ran there. */
const PLANNED_CLOUD: readonly Trace["reason"][] = ["needs-cloud-capability", "too-large-for-device", "device-too-slow", "set-to-cloud", "local-model-not-ready", "no-local-model"];

function baseReasonSentence(trace: Pick<Trace, "target" | "reason" | "needs">): string {
  if (trace.target === "device" && PLANNED_CLOUD.includes(trace.reason)) return "Ran on this device because the cloud could not be used just then.";
  switch (trace.reason) {
    case "needs-cloud-capability": {
      // Only the language needed the cloud: say the spec's line (the on-device model writes English).
      if (trace.needs?.length && trace.needs.every((n) => n === "non-english")) return "On-device answers are in English, so the cloud answered this one.";
      const need = needsPhrase(trace.needs);
      return need ? `Ran in the cloud because it needed to ${need}, which this device cannot do.` : "Ran in the cloud because it needed something only the cloud can do.";
    }
    case "policy-device-only":
      return "Ran on this device because your workspace keeps learner input on the device.";
    case "chunked-for-device":
      return "Ran on this device in small pieces, because the input was long but private and fast enough to split up.";
    case "too-large-for-device":
      return "Ran in the cloud because the prompt was too large for the on-device model.";
    case "offline":
      return trace.target === "device" ? "Ran on this device because you are offline." : "Waited for a connection, then ran in the cloud.";
    case "cloud-limit-reached":
      return "Ran on this device because today's cloud allowance is used up.";
    case "device-too-slow":
      return "Ran in the cloud because this device has been slow to start answers. You can still choose this device in the sheet.";
    case "set-to-cloud":
      return "Ran in the cloud because this kind of task is set to start there.";
    case "local-model-ready":
      return "Ran on this device because the answer is short, private and the on-device model is ready.";
    case "local-model-not-ready":
      return "Ran in the cloud because the on-device model is not ready yet.";
    case "no-local-model":
      return "Ran in the cloud because this browser has no on-device model.";
    case "escalated-invalid-output":
      return "Started on this device, then moved to the cloud because the device answer was not valid after one repair.";
    case "escalated-low-confidence":
      return "Started on this device, then moved to the cloud because the device was unsure of its answer.";
    case "cloud-failed":
      return "Started in the cloud, but the cloud did not answer, so this device answered instead.";
    case "escalated-no-first-word":
      return "Started on this device, then moved to the cloud because the device took too long to begin.";
    case "escalated-device-start":
      return "The model on this device could not start, so the cloud answered.";
  }
}

/** How long, in the unit a learner thinks in: "1.2 s", "340 ms". */
export function formatMs(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
}

/** Names for the trace list. */
const KIND_LABEL: Partial<Record<TaskKind, string>> = {
  explain: "Explanation",
  hint: "Hint",
  grade: "Marking",
  "grade.ink": "Reading handwriting",
  "live.transcribe": "Live dictation",
  quiz: "Quiz",
  plan: "Plan",
  classify: "Intent",
  intent: "Intent",
  rerank: "Ranking passages",
  cleanup: "Clean-up",
  transcribe: "Transcription",
  teachback: "Teach-back",
  solve: "Worked solution",
  chat: "Chat",
  research: "Research",
  "pack.outline": "Unit outline",
  "pack.section": "Unit section",
  "pack.diagram": "Diagram",
  "pack.verify": "Checking",
  "pack.quick": "Quick pack",
  "audio.script": "Audio script",
  speak: "Speech",
  "syllabus.parse": "Reading syllabus",
  "course.roadmap": "Roadmap",
  "web.search": "Web search",
  "web.fetch": "Reading a page",
  "source.digest": "Source digest",
  "source.read": "Reading a source",
  "tutor.turn": "Tutor reply",
  "tutor.summarize": "Thread summary",
  "tutor.live": "Voice tutor",
  "visual.block": "Drawing",
  "cards.make": "Flashcards",
  "audio.overview": "Audio overview",
  suggest: "Suggestion",
  "code.explain": "Code explanation",
};
export const kindLabel = (kind: TaskKind): string => KIND_LABEL[kind] ?? kind;

export interface AllowanceView {
  used: number;
  limit: number;
  left: number;
  /** Epoch ms of the next local midnight, when the count starts again. */
  resetsAt: number;
}

export function allowanceOf(usedToday: number, limit: number, now: number): AllowanceView {
  const reset = new Date(now);
  reset.setHours(24, 0, 0, 0);
  return { used: usedToday, limit, left: Math.max(0, limit - usedToday), resetsAt: reset.getTime() };
}

export interface RouteInputs {
  online: boolean;
  device: RuntimeState["device"];
  downloadProgress: number;
  deviceSpeed: RuntimeState["deviceSpeed"];
  firstWordMs: number | null;
  routePref: RuntimeState["routePref"];
  inflight: readonly { target: "device" | "cloud"; startedAt: number }[];
  queued: number;
  cloudLeft: number;
  aiConfigured: boolean;
  /** The on-device model is starting up (the start-up warm-up, or the first call of this page load): a time then says nothing, so the chip says "Warming up". */
  warming?: boolean;
  /** A recent typical time to first word on this device, shown instead of a live counter while the device answers. */
  typicalMs?: number | null;
}

/** The control's state (design-direction §6): what is running, or what would run, and the detail line. */
export function deriveRouteState(i: RouteInputs, now: number): RouteState {
  if (i.device === "downloading") return { kind: "downloading", percent: Math.round(i.downloadProgress * 100), detail: "" };
  const running = i.inflight[0];
  if (running?.target === "device") {
    // A live counter on a device call climbs to 11-40 s while the model loads and looks broken: say what is happening, or what is usual.
    return { kind: "device", running: true, detail: i.warming ? "Gemma 4 · Warming up" : i.typicalMs ? `Gemma 4 · usually ${formatMs(i.typicalMs)}` : "Gemma 4 · working" };
  }
  if (running) {
    const secs = Math.max(0, (now - running.startedAt) / 1000).toFixed(1);
    return { kind: running.target, running: true, detail: `Gemini · ${secs} s` };
  }
  if (!i.online) return { kind: "offline", detail: i.queued > 0 ? `${i.queued} queued` : i.device === "ready" ? "Device only" : "Nothing can run" };
  const deviceReady = i.device === "ready" && i.routePref !== "cloud";
  if (deviceReady && i.warming) return { kind: "device", detail: "Gemma 4 · Warming up" };
  if (deviceReady) {
    // `firstWordMs` here is the latest call's time (see useRoute), never an average that can go stale.
    return { kind: "device", detail: `Gemma 4 · ${i.firstWordMs ? formatMs(i.firstWordMs) : "ready"}` };
  }
  return { kind: "cloud", detail: i.aiConfigured ? `Gemini · ${i.cloudLeft} left today` : "Not configured" };
}

/** Screen-reader text added after the words on the control, so the accessible name starts with what is shown (WCAG 2.5.3). */
export function routeAriaLabel(state: RouteState): string {
  switch (state.kind) {
    case "device":
    case "cloud":
      return `. Where AI runs${state.running ? ", working" : ""}. Open details`;
    case "offline":
      return ". Open details";
    case "downloading":
      return ". Offline tutoring is downloading. Open details";
  }
}
