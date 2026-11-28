import { createKernel, type Env, type Task } from "@learning-os/kernel";
import { createFakeAdapter, testEnv } from "@learning-os/kernel/testing";
import { describe, expect, it } from "vitest";
import { buildTurnTask } from "@/features/tutor/lib/turn";
import { pinnedTo } from "./otherWay";

const kernelIn = (env: Partial<Env>) => {
  // Like the real adapter, an ONLY_ON_DEVICE request is answered on the device.
  const adapter = createFakeAdapter((req) => ({ text: "An answer.", source: req.mode === "ONLY_ON_DEVICE" ? "device" : "cloud" }));
  return { adapter, kernel: createKernel({ adapter, env: () => testEnv(env), limits: { buckets: false, retry: false } }) };
};
// The Tutor's defaults: the web on, which made the old "flip the preference" re-run go to the cloud anyway.
const webTurn = (): Task => buildTurnTask({ mode: "explain", question: "What is a fake adapter?", courseTitle: "C", outline: "Course: C (1 unit).", sent: [], history: [], weak: [], web: true });

describe("Run on this device / Run in the cloud (MD-511)", () => {
  it("pins the re-run to the device, ONLY_ON_DEVICE, even with the web on and the cloud online", async () => {
    const { kernel, adapter } = kernelIn({ device: "ready", online: true });
    expect(kernel.plan(webTurn())).toMatchObject({ action: "run", target: "cloud" });
    const pinned = pinnedTo(webTurn(), "device");
    expect(kernel.plan(pinned)).toMatchObject({ action: "run", target: "device", mode: "ONLY_ON_DEVICE" });
    const result = await kernel.run(pinned);
    expect(result.status === "done" && result.trace.target).toBe("device");
    expect(adapter.calls[0]).toMatchObject({ mode: "ONLY_ON_DEVICE" });
  });

  it("pins it for another language and a long thread too, which the preference flip sent to the cloud", () => {
    const { kernel } = kernelIn({ device: "ready", online: true });
    const other = { ...webTurn(), needs: ["non-english" as const, "whole-context" as const] };
    expect(kernel.plan(pinnedTo(other, "device"))).toMatchObject({ action: "run", target: "device" });
  });

  it("cannot run on the device without a ready model: the Kernel refuses instead of answering in the cloud", () => {
    for (const device of ["unavailable", "downloading"] as const) {
      const { kernel } = kernelIn({ device, online: true });
      expect(kernel.plan(pinnedTo(webTurn(), "device"))).toMatchObject({ action: "reject", code: "NEEDS_LOCAL_MODEL" });
    }
  });

  it("refuses a prompt larger than the device holds, rather than sending it to the cloud", () => {
    const { kernel } = kernelIn({ device: "ready", online: true });
    const huge = { ...webTurn(), parts: [{ type: "text" as const, text: "word ".repeat(40_000) }], chunkable: false };
    expect(kernel.plan(pinnedTo(huge, "device"))).toMatchObject({ action: "reject", code: "TOO_LARGE_FOR_DEVICE" });
  });

  it("pins the other way to the cloud, and not for a task that must stay on the device", () => {
    const { kernel } = kernelIn({ device: "ready", online: true });
    const local = buildTurnTask({ mode: "explain", question: "q", courseTitle: null, sent: [], history: [], weak: [], web: false });
    expect(kernel.plan(local)).toMatchObject({ target: "device" });
    expect(kernel.plan(pinnedTo(local, "cloud"))).toMatchObject({ action: "run", target: "cloud" });
    expect(kernel.plan(pinnedTo({ ...local, privacy: "device-only" }, "cloud"))).toMatchObject({ action: "reject" });
  });

  it("changes only the task it pins: another call made meanwhile routes as before", () => {
    const { kernel } = kernelIn({ device: "ready", online: true });
    const original = webTurn();
    pinnedTo(original, "device");
    expect(original.privacy).toBeUndefined();
    expect(kernel.plan(webTurn())).toMatchObject({ target: "cloud" });
  });
});
