import type { Job } from "@learning-os/schema";
import { describe, expect, it } from "vitest";
import { failuresBySource, shortFailure } from "./failure";

const job = (over: Partial<Job>): Job => ({ id: "j", kind: "web.search", params: { sourceId: "s1" }, state: "failed", progress: { done: 0, total: 0, label: "" }, where: "cloud", attempts: 1, createdAt: 1, updatedAt: 1, ...over }) as Job;

describe("shortFailure", () => {
  it("says what went wrong in a few words", () => {
    expect(shortFailure("The search returned no answer. Try wording it differently.")).toBe("no answer");
    expect(shortFailure("AI: Response error: Candidate was blocked due to RECITATION:")).toBe("page not copyable");
    expect(shortFailure("The model returned no answer (MAX_TOKENS).")).toBe("no answer");
    expect(shortFailure("The search found no sources to rest the answer on, so it was not saved.")).toBe("no sources");
    expect(shortFailure("That page could not be read. It may need a sign-in.")).toBe("page not readable");
    expect(shortFailure("Something odd")).toBe("see Jobs");
    expect(shortFailure(undefined)).toBe("see Jobs");
  });
});

describe("failuresBySource", () => {
  it("keeps the newest failed job per source and ignores the rest", () => {
    const map = failuresBySource([
      job({ id: "a", updatedAt: 1, error: "no answer" }),
      job({ id: "b", updatedAt: 5, error: "found no sources" }),
      job({ id: "c", updatedAt: 9, state: "done", error: "no answer" }),
      job({ id: "d", params: { sourceId: "s2" }, updatedAt: 2, error: "no answer" }),
    ]);
    expect(map.get("s1")).toBe("no sources");
    expect(map.get("s2")).toBe("no answer");
  });
});
