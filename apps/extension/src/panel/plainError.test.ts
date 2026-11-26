import { describe, expect, it } from "vitest";
import { isCloudOutOfReach, plainError } from "./plainError";

describe("plainError", () => {
  it("says the cloud is out of reach, without codes or addresses, for a refused call", () => {
    const text = plainError(new Error("AI: Error fetching from https://firebasevertexai.googleapis.com/v1beta/x: [403 ] permission denied"));
    expect(text).toContain("The cloud isn't reachable right now.");
    expect(text).not.toMatch(/403|https?:|permission|firebase/i);
  });
  it("keeps a short plain message and drops addresses", () => {
    expect(plainError(new Error("Choose a smaller selection https://x.y/z"))).toBe("Choose a smaller selection");
  });
  it("does not blame the cloud for a request the service could not read", () => {
    expect(isCloudOutOfReach("[400 ] too many states for serving")).toBe(false);
  });
  it("never shows a long raw dump", () => {
    expect(plainError(new Error("x".repeat(400)))).toBe("That did not work. Try again.");
  });
});
