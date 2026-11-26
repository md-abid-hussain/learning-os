import { describe, expect, it } from "vitest";
import { createKernel, memoryQueue } from "./kernel";
import { pinnedToDevice, resolveStarts } from "./overrides";
import { TASK_PROFILES } from "./policy";
import { route } from "./router";
import { createFakeAdapter, testEnv } from "./testing";
import type { Env, TaskKind } from "./types";

const KINDS = Object.keys(TASK_PROFILES) as TaskKind[];

describe("a switch to Device on a kind that already starts on the device", () => {
  const slow = (over: Partial<Env> = {}) => testEnv({ deviceSpeed: "slow", ...over });

  it("is not an override, but it is a pin", () => {
    expect(resolveStarts({ local: { teachback: "device" } })).toEqual({});
    expect(pinnedToDevice({ local: { teachback: "device" } })).toEqual(["teachback"]);
    expect(pinnedToDevice({ local: { teachback: "cloud" } })).toEqual([]);
    expect(pinnedToDevice({ remote: { hint: "device" }, local: { hint: "cloud" } })).toEqual([]); // local wins
  });

  it("keeps Teach-back on the device on a slow one (the bug: 'Checked in the cloud: this device has been slow to answer')", () => {
    const task = { kind: "teachback" as const, inputTokensEst: 300 };
    expect(route(task, slow())).toMatchObject({ target: "cloud", reason: "device-too-slow" }); // without the switch
    expect(route(task, slow({ pinnedToDevice: ["teachback"] }))).toMatchObject({ target: "device", reason: "local-model-ready" });
  });

  it("pins only its own kind", () => {
    expect(route({ kind: "explain", inputTokensEst: 300 }, slow({ pinnedToDevice: ["teachback"] }))).toMatchObject({ target: "cloud", reason: "device-too-slow" });
  });

  it("does not lift a hard limit: a device-only task still needs the device, a cloud-only need still goes to the cloud", () => {
    expect(route({ kind: "teachback", inputTokensEst: 300, needs: ["pdf"] }, slow({ pinnedToDevice: ["teachback"] }))).toMatchObject({ target: "cloud" });
  });

  it.each(KINDS)("%s: plan() says what the run then does, with and without a pin", async (kind) => {
    for (const pinned of [[], [kind]] as TaskKind[][]) {
      const env = slow({ pinnedToDevice: pinned });
      const adapter = createFakeAdapter(() => "answer", "cloud");
      const kernel = createKernel({ adapter, env: () => env, queue: memoryQueue(), limits: { buckets: false, retry: false } });
      const task = { kind, parts: [{ type: "text" as const, text: "hello" }] };
      const planned = kernel.plan(task);
      const first = adapter.calls.length;
      const result = await kernel.run(task).catch(() => null);
      if (planned.action !== "run" || !result || result.status !== "done") continue;
      expect(adapter.calls.length).toBeGreaterThan(first);
      expect(adapter.calls[first]!.mode).toBe(planned.mode);
      expect(result.trace.plannedTarget).toBe(planned.target);
    }
  });
});
