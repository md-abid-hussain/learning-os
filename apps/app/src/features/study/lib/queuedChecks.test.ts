import type { DoneResult, QueuedJob } from "@learning-os/kernel";
import { beforeEach, describe, expect, it, vi } from "vitest";

const held = vi.hoisted(() => ({ hear: null as ((job: unknown, done: unknown) => void) | null, cleared: null as (() => void) | null }));
vi.mock("@/kernel/runtime", () => ({
  onSessionCleared: (listener: () => void) => {
    held.cleared = listener;
    return () => undefined;
  },
  onQueuedJobDone: (listener: (job: unknown, done: unknown) => void) => {
    held.hear = listener;
    return () => undefined;
  },
}));

import { forgetQueuedCheck, queuedCheck, rememberQueuedCheck, subscribeQueuedChecks } from "./queuedChecks";

const POINTS = ["Afterload is the resistance the ventricle ejects against.", "Higher afterload lowers stroke volume."];
const reply = JSON.stringify({ points: [{ n: 1, status: "covered", reason: "ok" }, { n: 2, status: "missed", reason: "not yet" }], followUp: "What raises it?", confidence: 0.9 });
const done = (text: string) => ({ text, trace: { target: "cloud" } }) as unknown as DoneResult;
const job = (id: string) => ({ id }) as unknown as QueuedJob;
const EXPLANATION = "It is the pushback the heart works against with each beat of blood out";

beforeEach(() => forgetQueuedCheck("p.c"));

describe("queued teach-back checks", () => {
  it("keep the waiting check outside the screen and finish it when the job is done, even with nobody listening", () => {
    rememberQueuedCheck("p.c", { jobId: "j1", explanation: EXPLANATION, keyPoints: POINTS });
    expect(queuedCheck("p.c")).toMatchObject({ jobId: "j1" });
    const seen = vi.fn();
    const stop = subscribeQueuedChecks(seen);
    held.hear!(job("other"), done(reply));
    expect(queuedCheck("p.c")?.result).toBeUndefined();
    held.hear!(job("j1"), done(reply));
    expect(queuedCheck("p.c")?.result?.value).toMatchObject({ covered: 1, total: 2 });
    expect(seen).toHaveBeenCalled();
    stop();
  });
  it("marks an unusable answer as failed, and forgets on request", () => {
    rememberQueuedCheck("p.c", { jobId: "j2", explanation: EXPLANATION, keyPoints: POINTS });
    held.hear!(job("j2"), done("not json"));
    expect(queuedCheck("p.c")?.failed).toBe(true);
    forgetQueuedCheck("p.c");
    expect(queuedCheck("p.c")).toBeUndefined();
  });
  it("are all dropped when the session is cleared (sign-out, another person)", () => {
    rememberQueuedCheck("p.c", { jobId: "j3", explanation: EXPLANATION, keyPoints: POINTS });
    held.cleared!();
    expect(queuedCheck("p.c")).toBeUndefined();
  });
});
