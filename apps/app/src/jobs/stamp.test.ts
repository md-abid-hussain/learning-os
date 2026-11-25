import { afterEach, describe, expect, it, vi } from "vitest";
import type { JobRuntime } from "@learning-os/jobs";
import { setPolicyProvider, stampPolicy } from "@/kernel/runtime";
import type { Task } from "@learning-os/kernel";
import { stampJobParams, stampJobs } from "./runtime";

afterEach(() => setPolicyProvider(null));
const task = { kind: "chat", parts: [{ type: "text", text: "x" }] } as never as Task;

function fake() {
  const handlers = new Map<string, (ctx: never) => Promise<unknown>>();
  const enqueued: unknown[] = [];
  const rt = { enqueue: vi.fn(async (input: unknown) => (enqueued.push(input), input)), register: (kind: string, h: (ctx: never) => Promise<unknown>) => void handlers.set(kind, h) } as never as JobRuntime;
  return { rt: stampJobs(rt), handlers, enqueued };
}

describe("background jobs under a device-only class", () => {
  it("stamps params only when a device-only class applies", () => {
    expect(stampJobParams({ a: 1 }, true)).toEqual({ a: 1, deviceOnly: true });
    expect(stampJobParams({ a: 1 }, false)).toEqual({ a: 1 });
  });

  it("a job enqueued on a device-only class screen makes device-only tasks later, wherever the person is", async () => {
    const { rt, handlers, enqueued } = fake();
    setPolicyProvider(() => ({ policyDeviceOnly: true, cloudBudgetExhausted: false }));
    await rt.enqueue({ kind: "unit.build" as never, params: { courseId: "c" } });
    const stamped = enqueued[0] as { params: Record<string, unknown> };
    expect(stamped.params).toEqual({ courseId: "c", deviceOnly: true });

    setPolicyProvider(null); // the person has left the class; the job runs now
    let madeInside: Task | null = null;
    let madeOutside: Task | null = null;
    rt.register("unit.build" as never, async () => {
      madeInside = stampPolicy(task);
    });
    await handlers.get("unit.build")!({ job: { params: stamped.params }, enqueueChild: async (i: unknown) => i } as never);
    madeOutside = stampPolicy(task);
    expect((madeInside as Task | null)?.privacy).toBe("device-only");
    expect((madeOutside as Task | null)?.privacy).toBeUndefined(); // the scope ends with the job
  });

  it("a job started on a normal screen is not held to device-only", async () => {
    const { rt, handlers } = fake();
    let inside: Task | null = null;
    rt.register("unit.build" as never, async () => {
      inside = stampPolicy(task);
    });
    await handlers.get("unit.build")!({ job: { params: {} }, enqueueChild: async (i: unknown) => i } as never);
    expect((inside as Task | null)?.privacy).toBeUndefined();
  });

  it("children of a stamped job are stamped too", async () => {
    const { rt, handlers } = fake();
    const children: unknown[] = [];
    rt.register("unit.build" as never, async (ctx) => void (await (ctx as never as { enqueueChild(i: unknown): Promise<unknown> }).enqueueChild({ kind: "unit.build", params: { unitId: "u" } })));
    await handlers.get("unit.build")!({ job: { params: { deviceOnly: true } }, enqueueChild: async (i: unknown) => (children.push(i), i) } as never);
    expect(children[0]).toMatchObject({ params: { unitId: "u", deviceOnly: true } });
  });
});
