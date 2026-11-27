import { createKernel, type DoneResult, type Env, type GenerateRequest, type GenerateResult, type JobQueue, type ModelAdapter, type QueuedJob } from "@learning-os/kernel";
import { testEnv } from "@learning-os/kernel/testing";
import { describe, expect, it, vi } from "vitest";
import { createSnapSession } from "./session";

const QUESTION = "Solve for x: $3(x - 2) + 4 = 19$";
const PHOTO = { mimeType: "image/jpeg" as const, base64: "AAAA" };

function setup(initial: Partial<Env> = {}, reply?: (req: GenerateRequest) => string | Partial<GenerateResult>) {
  let env = testEnv(initial);
  const calls: GenerateRequest[] = [];
  const listeners = new Set<(job: QueuedJob, result: DoneResult) => void>();
  const jobs = new Map<string, QueuedJob>();
  const queue: JobQueue = {
    add: async (job) => void jobs.set(job.id, job),
    all: async () => [...jobs.values()],
    remove: async (id) => void jobs.delete(id),
  };
  const adapter: ModelAdapter = {
    async generate(req) {
      calls.push(req);
      const onDevice = req.mode === "ONLY_ON_DEVICE" || req.mode === "PREFER_ON_DEVICE";
      const out = reply?.(req) ?? defaults(req);
      return { source: onDevice ? "device" : "cloud", ...(typeof out === "string" ? { text: out } : out) } as GenerateResult;
    },
  };
  const kernel = createKernel({
    adapter,
    env: () => env,
    queue,
    limits: { buckets: false, retry: false },
    onJobDone: (job, result) => listeners.forEach((listener) => listener(job, result)),
  });
  const notices: string[] = [];
  let n = 0;
  const session = createSnapSession({
    kernel: () => kernel,
    cancelQueued: async (id) => void jobs.delete(id),
    onJobDone: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    newId: () => `snap-${(n += 1)}`,
    notify: (message) => notices.push(message),
  });
  return { session, kernel, calls, jobs, notices, setEnv: (over: Partial<Env>) => (env = { ...env, ...over }) };
}

const defaults = (req: GenerateRequest): string | Partial<GenerateResult> => {
  const system = req.system ?? "";
  if (system.includes("read one homework")) return QUESTION;
  if (system.includes("write a worked solution")) return { text: "1. Take 4 away.\n2. Divide by 3.\n3. Add 2.\n\nAnswer: 7", codeExecutions: [{ code: "x", output: "7", outcome: "ok" }] };
  if (system.includes("solve one numeric question independently")) return { text: '{"value": 7}', codeExecutions: [{ code: "x", output: "7", outcome: "ok" }] };
  return "Which operation undoes the + 4?";
};

describe("a photo session", () => {
  it("reads the photo, then writes up to three hints and stops", async () => {
    const { session } = setup();
    const id = await session.startPhoto(PHOTO);
    await session.idle(id);
    expect(session.get(id)).toMatchObject({ stage: "read", question: QUESTION });
    expect(session.get(id)!.readTrace?.target).toBe("cloud");
    for (let i = 0; i < 5; i += 1) await session.showHint(id);
    const snap = session.get(id)!;
    expect(snap.hints).toHaveLength(3);
    expect(snap.hints.every((h) => h.trace?.target === "device")).toBe(true);
    expect(snap.solution.status).toBe("idle");
  });

  it("never asks for the worked solution until the learner does", async () => {
    const { session, calls } = setup();
    const id = await session.startPhoto(PHOTO);
    await session.idle(id);
    await session.showHint(id);
    // Only the reading went to the cloud (it carries the photo); hints stay on the device.
    expect(calls.filter((c) => c.mode === "ONLY_IN_CLOUD").every((c) => c.parts.some((p) => p.type === "image"))).toBe(true);
    await session.showSolution(id);
    const snap = session.get(id)!;
    expect(snap.solution.status === "done" && snap.solution.solution.check.status).toBe("confirmed");
    expect(calls.filter((c) => c.codeExecution)).toHaveLength(2);
  });

  it("offline with no device model: waits, can be cancelled with nothing sent, and finishes after the reconnect", async () => {
    const { session, kernel, calls, jobs, setEnv } = setup({ online: false, device: "unavailable" });
    const id = await session.startPhoto(PHOTO);
    await session.idle(id);
    expect(session.get(id)).toMatchObject({ stage: "queued" });
    expect(jobs.size).toBe(1);
    expect(calls).toHaveLength(0);

    const second = await session.startPhoto(PHOTO);

    await session.idle(second);
    await session.cancel(second);
    expect(jobs.size).toBe(1);

    setEnv({ online: true });
    await kernel.drain();
    await Promise.resolve();
    expect(session.get(id)).toMatchObject({ stage: "read", question: QUESTION });
    expect(session.get(id)!.readTrace?.target).toBe("cloud");
  });

  it("a typed problem goes straight to the question and gets device hints offline", async () => {
    const { session, calls } = setup({ online: false });
    const id = session.startTyped(`  ${QUESTION}  `)!;
    expect(session.get(id)).toMatchObject({ source: "typed", stage: "read", question: QUESTION, readTrace: null });
    await session.showHint(id);
    expect(session.get(id)!.hints[0]!.trace?.target).toBe("device");
    expect(calls).toHaveLength(1);
    expect(session.startTyped("   ")).toBeNull();
  });

  it("queues the worked solution offline, lists it, cancels it, and delivers it on reconnect", async () => {
    const { session, kernel, calls, jobs, notices, setEnv } = setup({ online: false });
    const id = session.startTyped(QUESTION)!;
    await session.showSolution(id);
    expect(session.get(id)!.solution.status).toBe("queued");
    expect(jobs.size).toBe(1);
    expect(calls).toHaveLength(0);

    await session.cancel(id);
    expect(session.get(id)!.solution.status).toBe("idle");
    expect(jobs.size).toBe(0);

    await session.showSolution(id);
    setEnv({ online: true });
    await kernel.drain();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const solution = session.get(id)!.solution;
    expect(solution.status === "done" && solution.solution.check.status).toBe("confirmed");
    expect(notices).toEqual(["Worked solution is ready"]);
  });

  it("editing the question restarts the hints and drops the old worked solution", async () => {
    const { session } = setup();
    const id = session.startTyped(QUESTION)!;
    await session.showHint(id);
    await session.showSolution(id);
    session.editQuestion(id, "Solve for x: $2x + 1 = 9$");
    expect(session.get(id)).toMatchObject({ question: "Solve for x: $2x + 1 = 9$", edited: true, hints: [], solution: { status: "idle" } });
  });

  it("says why a worked solution was refused, in a device-only workspace and over the allowance", async () => {
    const deviceOnly = setup({ policyDeviceOnly: true });
    const a = deviceOnly.session.startTyped(QUESTION)!;
    await deviceOnly.session.showSolution(a);
    expect(deviceOnly.session.get(a)!.solution).toEqual({ status: "blocked", code: "NEEDS_CLOUD_BUT_DEVICE_ONLY" });
    await deviceOnly.session.showHint(a);
    expect(deviceOnly.session.get(a)!.hints).toHaveLength(1);
    expect(deviceOnly.calls.every((c) => c.mode === "ONLY_ON_DEVICE")).toBe(true);

    const limited = setup({ cloudBudgetExhausted: true });
    const b = limited.session.startTyped(QUESTION)!;
    await limited.session.showSolution(b);
    expect(limited.session.get(b)!.solution).toEqual({ status: "blocked", code: "CLOUD_LIMIT_REACHED" });
    await limited.session.showHint(b);
    expect(limited.session.get(b)!.hints).toHaveLength(1);
  });

  it("never lets a hint that states the answer onto the screen", async () => {
    const { session } = setup({}, (req) => (req.system?.includes("write one hint") ? "So x = 7, which you can check." : defaults(req)));
    const id = session.startTyped(QUESTION)!;
    await session.showHint(id);
    const hint = session.get(id)!.hints[0]!;
    expect(hint.trace).toBeNull();
    expect(hint.text).not.toMatch(/7/);
  });
});

describe("a queued hint that finishes after the question was edited", () => {
  it("is dropped, not shown under the new question", async () => {
    const { session, kernel, setEnv } = setup({ online: false, device: "unavailable" });
    const id = session.startTyped(QUESTION)!;
    await session.showHint(id);
    expect(session.get(id)!.hintStatus).toBe("queued");
    setEnv({ online: true });
    const drained = kernel.drain();
    session.editQuestion(id, "Solve for x: $2x + 1 = 9$");
    await drained;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(session.get(id)!.hints).toEqual([]);
  });
});

describe("the photo preview address", () => {
  it("stays valid while the session exists (leaving and coming back) and is released only when the session is discarded", async () => {
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const { session } = setup();
    const id = await session.startPhoto(PHOTO, "blob:http://localhost/abc");
    await session.idle(id);
    expect(session.get(id)?.photoUrl).toBe("blob:http://localhost/abc");
    expect(revoke).not.toHaveBeenCalled();
    session.discard(id);
    expect(revoke).toHaveBeenCalledWith("blob:http://localhost/abc");
    revoke.mockRestore();
  });

  it("opens on Reading… at once, before the photo has been read", async () => {
    const { session } = setup();
    const id = await session.startPhoto(PHOTO);
    expect(session.get(id)).toMatchObject({ stage: "reading", question: "" });
    await session.idle(id);
    expect(session.get(id)).toMatchObject({ stage: "read", question: QUESTION });
  });

  it("drops a hint that was being written when the question was edited, even if the same words were put back", async () => {
    const { session } = setup();
    const id = session.startTyped(QUESTION)!;
    const slow = session.showHint(id);
    session.editQuestion(id, "Solve for y: y + 1 = 2");
    session.editQuestion(id, QUESTION);
    await slow;
    expect(session.get(id)!.hints).toHaveLength(0);
    expect(session.get(id)!.hintStatus).toBe("idle");
    await session.showHint(id);
    expect(session.get(id)!.hints).toHaveLength(1);
  });

  it("a queued reading that finishes after the learner typed their own question does not overwrite it", async () => {
    const { session, kernel, jobs, setEnv } = setup({ online: false, device: "unavailable" });
    const id = await session.startPhoto(PHOTO);
    await session.idle(id);
    expect(session.get(id)).toMatchObject({ stage: "queued" });
    session.editQuestion(id, "My own question: 2 + 2");
    expect(session.get(id)).toMatchObject({ stage: "read", question: "My own question: 2 + 2" });
    expect(jobs.size).toBe(0);
    setEnv({ online: true });
    await kernel.drain();
    await Promise.resolve();
    expect(session.get(id)).toMatchObject({ stage: "read", question: "My own question: 2 + 2" });
  });

  it("clear() empties every snap, cancels queued work and releases the photo previews", async () => {
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const { session, jobs } = setup({ online: false, device: "unavailable" });
    const id = await session.startPhoto(PHOTO, "blob:http://localhost/one");
    await session.idle(id);
    expect(jobs.size).toBe(1);
    const typed = session.startTyped(QUESTION)!;
    session.clear();
    expect(session.get(id)).toBeUndefined();
    expect(session.get(typed)).toBeUndefined();
    expect(jobs.size).toBe(0);
    expect(revoke).toHaveBeenCalledWith("blob:http://localhost/one");
    revoke.mockRestore();
  });
});
