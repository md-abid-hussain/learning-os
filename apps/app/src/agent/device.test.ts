import { KernelError } from "@learning-os/kernel";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/data/db";

const state = { online: true, routePref: "auto" as "auto" | "device" | "cloud" };
let exhausted = false;
const runTask = vi.fn();
vi.mock("@/kernel/runtime", () => ({
  getRuntimeState: () => state,
  getEnv: () => ({ cloudBudgetExhausted: exhausted }),
  deviceOnlyNow: () => false,
  runTask: (...a: unknown[]) => runTask(...a),
}));

import { answerOnDevice, deviceAnswerNow } from "./device";

beforeEach(async () => {
  exhausted = false;
  runTask.mockReset();
  await Promise.all([db.courses.clear(), db.packs.clear(), db.sources.clear(), db.passages.clear()]);
});

describe("the daily cloud allowance (MD-511)", () => {
  it("sends ask surfaces to the device once the allowance is used up, not to a refused cloud call", () => {
    expect(deviceAnswerNow()).toBe(false);
    exhausted = true;
    expect(deviceAnswerNow()).toBe(true);
  });

  it("says the cloud is paused, not that the learner is offline, when there is no device model either", async () => {
    await db.sources.put({ id: "s1", kind: "text", title: "Notes", status: "ready", createdAt: 1 } as never);
    await db.passages.put({ id: "p1", sourceId: "s1", ord: 0, text: "Black-box testing checks behaviour from outside.", tokens: 12 });
    runTask.mockRejectedValue(new KernelError("CLOUD_LIMIT_REACHED", { action: "reject", code: "CLOUD_LIMIT_REACHED", reason: "cloud-limit-reached" } as never));
    const answer = await answerOnDevice("what is black-box testing?", { web: "off" });
    expect(answer).toMatchObject({ status: "unavailable", why: "allowance" });
  });
});
