import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/data/db";
import { memoryStudyDeps } from "@/features/study/lib/testing";

// The Kernel, the retriever, the material and the verdict call are replaced; the hook, the planner, the database and the echo checks are real.
const runTask = vi.fn();
const recordVerdicts = vi.fn();
const deviceSizedTurn = vi.fn();
let routePref: "auto" | "device" | "cloud" = "auto";
let env = { platform: "web", online: true, device: "ready", deviceSpeed: "fast", policyDeviceOnly: false, cloudBudgetExhausted: false };
vi.mock("@/kernel/runtime", () => ({
  getEnv: () => env,
  runTask: (...a: unknown[]) => runTask(...a),
  runOtherWay: async () => null,
  useRuntime: () => ({ routePref }),
  trackedKernel: () => ({ canEscalate: () => ({ escalate: false }) }),
}));
const search = vi.fn(async () => []);
vi.mock("@/features/library/lib/retriever", () => ({ rerankingRetriever: () => ({ search: (...a: unknown[]) => (search as (...x: unknown[]) => Promise<unknown[]>)(...a) }) }));
vi.mock("@/features/study/lib/useStudyDeps", () => {
  const deps = memoryStudyDeps();
  return { useStudyDeps: () => deps, useUid: () => "u1" };
});
vi.mock("./verdictRun", () => ({ recordVerdicts: (...a: unknown[]) => recordVerdicts(...a) }));
vi.mock("./replan", async (original) => ({ ...(await original<typeof import("./replan")>()), deviceSizedTurn: (...a: unknown[]) => deviceSizedTurn(...a) }));
const material = { passages: [] as unknown[], titles: new Map<string, string>(), tokens: 50 };
const OUTLINE = "Course: Unreal basics (1 unit). 1. Getting started: Editor; Levels";
vi.mock("./material", () => ({ COURSE_CARD_CHARS: 1600, loadMaterial: async () => material, indexMaterial: async () => {}, pinChoices: async () => [], courseOutline: async () => "Course: Unreal basics (1 unit). 1. Getting started: Editor; Levels" }));
vi.mock("./summary", async (original) => ({ ...(await original<typeof import("./summary")>()), summaryTask: () => ({}), planSummary: () => null }));

// These tests cover the device path and the verdicts; online turns run on the study agent (one test below).
let agentOnline = false;
const runStudyAgent = vi.fn();
vi.mock("@/agent/device", () => ({ deviceAnswerNow: () => !agentOnline }));
vi.mock("@/agent/run", () => ({ runStudyAgent: (...a: unknown[]) => runStudyAgent(...a) }));
const navigate = vi.fn();
vi.mock("react-router", async (original) => ({ ...(await original<typeof import("react-router")>()), useNavigate: () => navigate }));

import { useTutor } from "./useTutor";

const done = (text: string, target: "device" | "cloud" = "cloud") => ({ status: "done", text, trace: { target, reason: "test", taskId: "t1", latencyMs: 1 } });
const REPLY = "Subtract three from both sides, so the equation stays balanced.";
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

async function startQuiz() {
  await db.threads.put({ id: "tutor-all", courseId: null, mode: "quiz", scope: { course: true, sourceIds: [], web: false }, summary: "", messageCount: 2, updatedAt: 1 });
  await db.messages.bulkPut([
    { id: "m0", threadId: "tutor-all", role: "user", text: "quiz me", blocks: [], citations: [], createdAt: 1 },
    { id: "m1", threadId: "tutor-all", role: "tutor", text: "What do you do to both sides?", blocks: [], citations: [], createdAt: 2 },
  ]);
  const hook = renderHook(() => useTutor(null));
  await waitFor(() => expect(hook.result.current.mode).toBe("quiz"));
  return hook;
}

describe("useTutor verdicts (hook level)", () => {
  beforeEach(async () => {
    runTask.mockReset();
    recordVerdicts.mockReset();
    deviceSizedTurn.mockReset();
    search.mockClear();
    env = { platform: "web", online: true, device: "ready", deviceSpeed: "fast", policyDeviceOnly: false, cloudBudgetExhausted: false };
    await Promise.all([db.messages.clear(), db.threads.clear(), db.kv.clear()]);
  });

  it("lets a slow verdict finish when the learner answers again, and ends it only when they leave", async () => {
    runTask.mockResolvedValue(done(REPLY));
    const signals: AbortSignal[] = [];
    recordVerdicts.mockImplementation((input: { signal: AbortSignal }) => {
      signals.push(input.signal);
      return new Promise(() => {}); // never settles: a very slow device
    });
    const hook = await startQuiz();
    await act(async () => hook.result.current.send("I subtract 3 from both sides, x = 4"));
    await waitFor(() => expect(signals).toHaveLength(1));
    await act(async () => hook.result.current.send("and then x = 5"));
    await waitFor(() => expect(signals).toHaveLength(2));
    expect(signals[0]!.aborted).toBe(false);
    expect(signals[1]!.aborted).toBe(false);
    hook.unmount();
    expect(signals.every((s) => s.aborted)).toBe(true);
  });

  it("shows the note only for the latest turn: an older verdict that finishes late is written but not shown", async () => {
    runTask.mockResolvedValue(done(REPLY));
    const resolvers: Array<(n: unknown[]) => void> = [];
    recordVerdicts.mockImplementation(() => new Promise((resolve) => resolvers.push(resolve)));
    const hook = await startQuiz();
    const note = (title: string) => [{ title, correct: true, eventId: "e", ts: 1, conceptId: "c", packKey: "k" }];
    await act(async () => hook.result.current.send("x = 4"));
    await act(async () => hook.result.current.send("x = 5"));
    await waitFor(() => expect(resolvers).toHaveLength(2));
    await act(async () => resolvers[0]!(note("old")));
    expect(hook.result.current.recorded).toBeNull();
    await act(async () => resolvers[1]!(note("new")));
    await waitFor(() => expect(hook.result.current.recorded?.items[0]?.title).toBe("new"));
    hook.unmount();
  });

  it("records no verdict when the re-planned device turn also fails", async () => {
    // A whole-course turn that the device answered with scrap, then a smaller device prompt that throws.
    env = { ...env, device: "unavailable" };
    material.tokens = 20_000;
    material.passages = Array.from({ length: 60 }, (_, i) => ({ id: `p${i}`, sourceId: "s", text: "t", tokens: 10 }));
    runTask.mockResolvedValueOnce(done("", "device")).mockRejectedValueOnce(new Error("device model not ready"));
    deviceSizedTurn.mockResolvedValue({ task: { kind: "tutor.turn" }, sent: [] });
    const hook = await startQuiz();
    await act(async () => hook.result.current.send("x = 4"));
    await waitFor(() => expect(hook.result.current.pending?.phase).toBe("failed"));
    expect(deviceSizedTurn).toHaveBeenCalledTimes(1);
    expect(recordVerdicts).not.toHaveBeenCalled();
    material.tokens = 50;
    material.passages = [];
    hook.unmount();
  });

  it("calls no verdict for a plain question, and none after a failed turn", async () => {
    runTask.mockResolvedValue({ status: "queued" });
    const hook = await startQuiz();
    await act(async () => hook.result.current.send("x = 4"));
    await settle();
    expect(recordVerdicts).not.toHaveBeenCalled();
    runTask.mockResolvedValue(done(REPLY));
    await act(async () => hook.result.current.send("Why do we do that?"));
    await settle();
    expect(recordVerdicts).not.toHaveBeenCalled();
    hook.unmount();
  });

  it("Check my work retrieves a few passages even when the plan is the whole course", async () => {
    env = { ...env, device: "unavailable" };
    material.tokens = 20_000;
    material.passages = Array.from({ length: 60 }, (_, i) => ({ id: `p${i}`, sourceId: "s", text: "t", tokens: 10 }));
    material.titles = new Map([["s", "Source"]]);
    runTask.mockResolvedValue(done(REPLY));
    await db.threads.put({ id: "tutor-all", courseId: null, mode: "check", scope: { course: true, sourceIds: [], web: false }, summary: "", messageCount: 0, updatedAt: 1 });
    const hook = renderHook(() => useTutor(null));
    await waitFor(() => expect(hook.result.current.mode).toBe("check"));
    await act(async () => hook.result.current.send("3x + 5 = 20 so x = 5"));
    await settle();
    expect(search).toHaveBeenCalled();
    material.tokens = 50;
    material.passages = [];
    material.titles = new Map();
    hook.unmount();
  });

  it("keeps the marks after a reload, and what was undone stays undone (MD-433)", async () => {
    runTask.mockResolvedValue(done(REPLY));
    const mark = { title: "Isolating a variable", correct: false, eventId: "ev-1", ts: 5, conceptId: "c1", packKey: "k1" };
    recordVerdicts.mockResolvedValue([mark]);
    const first = await startQuiz();
    await act(async () => first.result.current.send("x = 4"));
    await waitFor(() => expect(first.result.current.recorded?.items[0]?.undone).toBeFalsy());
    await waitFor(() => expect(first.result.current.recorded).not.toBeNull());
    first.unmount();
    // A fresh mount (a reload) finds the same marks, not undone.
    const second = renderHook(() => useTutor(null));
    await waitFor(() => expect(second.result.current.recorded?.items[0]?.title).toBe("Isolating a variable"));
    expect(second.result.current.recorded?.items[0]?.undone).toBeFalsy();
    let ok = false;
    await act(async () => void (ok = await second.result.current.undo(0)));
    expect(ok).toBe(true);
    expect(second.result.current.recorded?.items[0]?.undone).toBe(true);
    second.unmount();
    // After another reload the label is still "undone", read from the log.
    const third = renderHook(() => useTutor(null));
    await waitFor(() => expect(third.result.current.recorded?.items[0]?.undone).toBe(true));
    // The next message clears the note.
    await act(async () => third.result.current.send("what else?"));
    await waitFor(() => expect(third.result.current.recorded).toBeNull());
    third.unmount();
  });

  it("ends a running verdict when the thread is cleared, so it cannot save marks back", async () => {
    runTask.mockResolvedValue(done(REPLY));
    let signal!: AbortSignal;
    recordVerdicts.mockImplementation((input: { signal: AbortSignal }) => {
      signal = input.signal;
      return new Promise(() => {});
    });
    const hook = await startQuiz();
    await act(async () => hook.result.current.send("x = 4"));
    await waitFor(() => expect(signal).toBeDefined());
    expect(signal.aborted).toBe(false);
    await act(async () => hook.result.current.clear());
    expect(signal.aborted).toBe(true);
    expect(await db.kv.get("tutor-marks:tutor-all")).toBeUndefined();
    hook.unmount();
  });

  it("is not mode-ready until the saved thread has loaded, so the pills never flash the default", async () => {
    await db.threads.put({ id: "tutor-all", courseId: null, mode: "check", scope: { course: true, sourceIds: [], web: false }, summary: "", messageCount: 0, updatedAt: 1 });
    const hook = renderHook(() => useTutor(null));
    expect(hook.result.current.modeReady).toBe(false);
    await waitFor(() => expect(hook.result.current.modeReady).toBe(true));
    await waitFor(() => expect(hook.result.current.mode).toBe("check"));
    hook.unmount();
    // A thread that was never saved is also "ready": the default mode stays.
    await db.threads.clear();
    const fresh = renderHook(() => useTutor(null));
    await waitFor(() => expect(fresh.result.current.modeReady).toBe(true));
    expect(fresh.result.current.mode).toBe("explain");
    fresh.unmount();
  });

  it("words a refused cloud call plainly and marks it, never with the service's own text", async () => {
    env = { ...env, online: true, device: "unavailable" };
    runTask.mockRejectedValueOnce(new Error("AI: Error fetching from https://firebasevertexai.googleapis.com/v1beta/x: [403 ] permission denied"));
    const hook = renderHook(() => useTutor(null));
    await waitFor(() => expect(hook.result.current.modeReady).toBe(true));
    await act(async () => hook.result.current.send("Why do we subtract?"));
    await waitFor(() => expect(hook.result.current.pending?.phase).toBe("failed"));
    const pending = hook.result.current.pending;
    expect(pending?.phase === "failed" && pending.cloud).toBe(true);
    expect(pending?.phase === "failed" && pending.reason).not.toMatch(/403|https?:|firebase/i);
    hook.unmount();
  });

  it("says at once, before any reading or model call, when it is offline with no on-device model", async () => {
    env = { ...env, online: false, device: "unavailable" };
    const hook = renderHook(() => useTutor(null));
    await waitFor(() => expect(hook.result.current.modeReady).toBe(true));
    const started = Date.now();
    await act(async () => hook.result.current.send("Why do we subtract?"));
    await waitFor(() => expect(hook.result.current.pending?.phase).toBe("failed"));
    expect(Date.now() - started).toBeLessThan(2000);
    const pending = hook.result.current.pending;
    expect(pending?.phase === "failed" && pending.reason).toMatch(/offline and this browser has no on-device model/);
    expect(runTask).not.toHaveBeenCalled();
    expect(search).not.toHaveBeenCalled();
    expect(recordVerdicts).not.toHaveBeenCalled();
    hook.unmount();
  });

  it("answers in the course's language, and in the question's when that is plainly another one; both need the cloud", async () => {
    runTask.mockResolvedValue(done(REPLY));
    await db.courses.put({ id: "c-ar", title: "Arabic course", tone: "indigo", unitIndex: 1, unitCount: 1, unitTitle: "U", cardsDue: 0, weakConcepts: [], updatedAt: 1, course: { id: "c-ar", title: "Arabic course", language: "ar", units: [], exams: [], buildPrefs: { where: "cloud", auto: true, enrichWithWeb: false }, createdAt: 1, updatedAt: 1 } } as never);
    const hook = renderHook(() => useTutor("c-ar"));
    await waitFor(() => expect(hook.result.current.modeReady).toBe(true));
    // An English question in an Arabic course: the course's language.
    await act(async () => hook.result.current.send("Why do we do that?"));
    await waitFor(() => expect(runTask).toHaveBeenCalledTimes(1));
    expect(runTask.mock.calls[0]![0]).toMatchObject({ needs: ["non-english"] });
    expect(runTask.mock.calls[0]![0].system).toContain("Write your whole answer in Arabic");
    await waitFor(() => expect(hook.result.current.pending).toBeNull());
    // A question in Hindi in the same course: Hindi.
    await act(async () => hook.result.current.send("हम दोनों तरफ से 3 क्यों घटाते हैं? यह कैसे काम करता है?"));
    await waitFor(() => expect(runTask).toHaveBeenCalledTimes(2));
    expect(runTask.mock.calls[1]![0].system).toContain("Write your whole answer in Hindi");
    hook.unmount();
  });

  it("keeps the course's language for a formula-heavy line that only looks like another language", async () => {
    runTask.mockResolvedValue(done(REPLY));
    await db.courses.put({ id: "c-de", title: "Schaltungsanalyse", tone: "indigo", unitIndex: 1, unitCount: 1, unitTitle: "U", cardsDue: 0, weakConcepts: [], updatedAt: 1, course: { id: "c-de", title: "Schaltungsanalyse", language: "de", units: [], exams: [], buildPrefs: { where: "cloud", auto: true, enrichWithWeb: false }, createdAt: 1, updatedAt: 1 } } as never);
    const hook = renderHook(() => useTutor("c-de"));
    await waitFor(() => expect(hook.result.current.modeReady).toBe(true));
    // "x = 5 i y = 3 w tym" was read as Polish, and the answer came back in Polish in a German course.
    await act(async () => hook.result.current.send("x = 5 i y = 3 w tym U = 12 V I = 3 A"));
    await waitFor(() => expect(runTask).toHaveBeenCalledTimes(1));
    expect(runTask.mock.calls[0]![0].system).toContain("Write your whole answer in German");
    hook.unmount();
  });
});

describe("the web switch and Prefer this device (MD-511)", () => {
  it("starts with the web off when the learner prefers this device, and turns it off when they choose that", async () => {
    routePref = "device";
    const first = renderHook(() => useTutor("c-web-1"));
    await waitFor(() => expect(first.result.current.modeReady).toBe(true));
    expect(first.result.current.web).toBe(false);
    first.unmount();
    routePref = "auto";
    const second = renderHook(() => useTutor("c-web-2"));
    await waitFor(() => expect(second.result.current.modeReady).toBe(true));
    expect(second.result.current.web).toBe(true);
    routePref = "device";
    second.rerender();
    await waitFor(() => expect(second.result.current.web).toBe(false));
    second.unmount();
    routePref = "auto";
  });

  it("answers on a ready device when the cloud allowance is used up, even with the web switch on", async () => {
    env = { ...env, device: "ready", online: true, cloudBudgetExhausted: true };
    runTask.mockResolvedValue(done(REPLY, "device"));
    const hook = renderHook(() => useTutor("c-allowance"));
    await waitFor(() => expect(hook.result.current.modeReady).toBe(true));
    expect(hook.result.current.web).toBe(true);
    await act(async () => hook.result.current.send("How do I solve x + 3 = 7 by subtracting from both sides?"));
    await settle();
    // The turn went to the Kernel without Google Search, so the planner could put it on the device, not refuse it.
    expect(runTask).toHaveBeenCalledTimes(1);
    expect(runTask.mock.calls[0]![0].searchGrounding).toBeUndefined();
    expect(hook.result.current.pending).toBeNull();
    expect(hook.result.current.messages.some((m) => m.role === "tutor")).toBe(true);
    hook.unmount();
    env = { ...env, cloudBudgetExhausted: false };
  });
});

describe("useTutor on the study agent", () => {
  beforeEach(async () => {
    agentOnline = true;
    runStudyAgent.mockReset();
    await Promise.all([db.messages.clear(), db.threads.clear()]);
  });

  it("answers online through the agent with the course as scope, Answer mode by default, and saves its steps and citations", async () => {
    runStudyAgent.mockResolvedValue({ status: "done", general: true, text: "Unreal Engine 5.8 adds MegaLights [W1].", refs: [{ label: "W1", title: "UE 5.8", url: "https://dev.epicgames.com/ue58" }], steps: [{ tool: "web_search", label: "Searched the web: 3 pages", outcome: "ok" }], proposals: [], opens: [], latencyMs: 900 });
    const hook = renderHook(() => useTutor("c-ue"));
    await waitFor(() => expect(hook.result.current.modeReady).toBe(true));
    expect(hook.result.current.mode).toBe("explain");
    expect(hook.result.current.web).toBe(true);
    await act(async () => {
      await hook.result.current.send("What is new in Unreal Engine 5.8?");
    });
    expect(runStudyAgent).toHaveBeenCalledWith(expect.objectContaining({ surface: "tutor", scope: expect.objectContaining({ courseId: "c-ue", web: "auto" }), outline: OUTLINE, extra: expect.stringContaining("Tutor mode: Answer") }));
    expect(runTask).not.toHaveBeenCalled();
    // Both are saved in the same millisecond here, so their order is not the point: one question, one answer.
    await waitFor(() => expect(hook.result.current.messages.map((m) => m.role).sort()).toEqual(["tutor", "user"]));
    expect(hook.result.current.messages.find((m) => m.role === "tutor")).toMatchObject({ trace: { target: "cloud", reason: "agent" }, refs: [{ label: "W1" }], steps: [{ tool: "web_search" }], offMaterial: true });
    hook.unmount();
    agentOnline = false;
  });
});
