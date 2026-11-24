import { describe, expect, it } from "vitest";
import { friendlyError, jobStatusLine } from "./labels";

describe("friendlyError", () => {
  it("turns the App Check 403 from the user's screenshot into plain words, with no address or code", () => {
    const raw = "AI: Error fetching from https://firebasevertexai.googleapis.com/v1beta/projects/learning-os-ai/models/gemini-3.5-flash-lite:streamGenerateContent?alt=sse: AppCheck: Fetch server returned an HTTP error status. HTTP status: 403. (appCheck/fetch-status-error). (AI/error)";
    const out = friendlyError(raw);
    expect(out).toMatch(/App Check/);
    expect(out).not.toMatch(/https?:|googleapis|403/);
  });
  it("explains rate limits and offline, strips addresses from unknown errors and caps the length", () => {
    expect(friendlyError("429 quota exceeded")).toMatch(/allowance/);
    expect(friendlyError("TypeError: Failed to fetch")).toMatch(/No connection/);
    expect(friendlyError("Broke at https://example.org/very/long/path here")).toBe("Broke at here");
    expect(friendlyError("x ".repeat(200)).length).toBeLessThanOrEqual(140);
    expect(friendlyError("")).toBe("It did not finish.");
  });
  it("uses it in the status line", () => {
    expect(jobStatusLine({ state: "failed", attempts: 3, error: "AppCheck 403" })).toMatch(/^Stopped: The AI service did not accept/);
  });
});
