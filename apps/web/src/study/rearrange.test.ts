import { describe, expect, it } from "vitest";
import { rearrangeTask } from "./rearrange";
import type { WeekDay } from "./week";

const day = (key: string, rest = false): WeekDay => ({ key, label: key, today: key === "0", rest, minutes: rest ? 0 : 10, tags: rest ? [] : [{ key: `${key}-a`, label: "Variables" }] });

describe("rearrangeTask", () => {
  it("asks the cloud, because the learner asked for a rearrange", () => {
    const task = rearrangeTask([day("0"), day("1", true)], 25);
    expect(task.kind).toBe("plan");
    expect(task.needs).toEqual(["learner-chose-cloud"]);
    expect(task.parts[0]).toMatchObject({ type: "text" });
    expect((task.parts[0] as { text: string }).text).toContain("Rest day");
  });
});
