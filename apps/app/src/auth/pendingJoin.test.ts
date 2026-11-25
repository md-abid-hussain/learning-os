import { beforeEach, describe, expect, it } from "vitest";
import { PENDING_JOIN_KEY, PENDING_JOIN_TTL_MS, rememberJoin, takeAfterSignIn } from "./pendingJoin";

const token = `${"a".repeat(20)}.${"b".repeat(22)}`;
beforeEach(() => localStorage.clear());

describe("pending join", () => {
  it("returns to the invite once after sign-in", () => {
    rememberJoin(token, 1000);
    expect(takeAfterSignIn(2000)).toBe(`/join/${token}`);
    expect(takeAfterSignIn(2000)).toBe("/");
  });
  it("goes Home with nothing remembered, after an hour, or for anything that is not an invite", () => {
    expect(takeAfterSignIn()).toBe("/");
    rememberJoin(token, 0);
    expect(takeAfterSignIn(PENDING_JOIN_TTL_MS + 1)).toBe("/");
    rememberJoin("../../evil", 0);
    expect(localStorage.getItem(PENDING_JOIN_KEY)).toBeNull();
    localStorage.setItem(PENDING_JOIN_KEY, JSON.stringify({ token: "https://evil.example", at: Date.now() }));
    expect(takeAfterSignIn()).toBe("/");
    localStorage.setItem(PENDING_JOIN_KEY, "not json");
    expect(takeAfterSignIn()).toBe("/");
  });
});
