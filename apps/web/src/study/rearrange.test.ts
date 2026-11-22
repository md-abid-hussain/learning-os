import { describe, expect, it } from "vitest";
import { proposalFromText, rearrangeTask } from "./rearrange";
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

describe("proposalFromText", () => {
  const week = () => Array.from({ length: 7 }, (_, index) => day(String(index), index === 0));
  const reply = (rest: boolean) => JSON.stringify({ days: Array.from({ length: 7 }, () => ({ tags: ["Algebra"], rest })) });

  it("keeps a rest day as a rest day", () => {
    const days = week();
    const next = proposalFromText(days, reply(false));
    expect(next).toHaveLength(7);
    expect(next?.[0]).toMatchObject({ rest: true, minutes: 0, tags: [] });
    expect(next?.[1]).toMatchObject({ rest: false });
    expect(next?.[1]?.tags.map((tag) => tag.label)).toEqual(["Algebra"]);
  });

  it("returns seven days for valid JSON", () => {
    const days = Array.from({ length: 7 }, (_, index) => day(String(index)));
    const next = proposalFromText(days, reply(false));
    expect(next).toHaveLength(7);
    expect(next?.map((item) => item.label)).toEqual(days.map((item) => item.label));
  });

  it("returns null for garbage", () => {
    const days = week();
    expect(proposalFromText(days, "not json")).toBeNull();
    expect(proposalFromText(days, "{")).toBeNull();
    expect(proposalFromText(days, JSON.stringify({ days: [] }))).toBeNull();
  });
});
