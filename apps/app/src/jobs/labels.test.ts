import { describe, expect, it } from "vitest";
import { friendlyError, jobStatusLine } from "./labels";
import { waitLine } from "./waits";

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
  it("says plainly when the AI would not copy a page (RECITATION), without the raw error", () => {
    const out = friendlyError("AI: Response error: Candidate was blocked due to RECITATION: ");
    expect(out).toMatch(/word for word/);
    expect(out).not.toMatch(/RECITATION|Candidate/);
  });
  it("says plainly that the cloud was busy, without codes or addresses", () => {
    for (const raw of ["The model stayed busy after 4 attempts", "The cloud stayed busy. It tries again shortly.", "HTTP status: 503 (AI/error)", "The model is experiencing high demand"]) {
      const out = friendlyError(raw);
      expect(out).toBe("The cloud is busy right now. Nothing was lost: try again in a minute.");
    }
    expect(jobStatusLine({ state: "failed", attempts: 3, error: "The model stayed busy after 4 attempts" })).toMatch(/^Stopped: The cloud is busy right now/);
    // The old quota wording is untouched.
    expect(friendlyError("429 quota exceeded")).toMatch(/allowance/);
  });
  it("uses it in the status line", () => {
    expect(jobStatusLine({ state: "failed", attempts: 3, error: "AppCheck 403" })).toMatch(/^Stopped: The AI service did not accept/);
  });
});

describe("waitLine", () => {
  it("counts down a retry and a pacing wait, never below 1 s, and says what is happening when the length is unknown", () => {
    expect(waitLine({ reason: "retry", until: 12_000 }, 0)).toBe("Waiting for the cloud (retrying in 12 s)");
    expect(waitLine({ reason: "retry", until: 12_000 }, 11_500)).toBe("Waiting for the cloud (retrying in 1 s)");
    expect(waitLine({ reason: "retry", until: 12_000 }, 20_000)).toBe("Waiting for the cloud (retrying in 1 s)");
    expect(waitLine({ reason: "retry", until: 90_000 }, 0)).toBe("Waiting for the cloud (retrying in 2 min)");
    expect(waitLine({ reason: "retry" }, 0)).toBe("Waiting for the cloud (retrying shortly)");
    expect(waitLine({ reason: "pacing", until: 5000 }, 0)).toBe("Waiting for the cloud (next request in 5 s)");
    expect(waitLine({ reason: "pacing" }, 0)).toBe("Waiting for the cloud (other requests are ahead)");
  });
  it("says why a build waits: the rate limit, the learner's questions, or other builds taking turns (C14)", () => {
    expect(waitLine({ reason: "pacing", cause: "rate", until: 20_000 }, 0)).toBe("Cloud rate limit, next request in 20 s");
    expect(waitLine({ reason: "pacing", cause: "interactive", ahead: 2 }, 0)).toBe("2 of your questions go first");
    expect(waitLine({ reason: "pacing", cause: "interactive", ahead: 1 }, 0)).toBe("Your question goes first");
    expect(waitLine({ reason: "pacing", cause: "shared", ahead: 2 }, 0)).toBe("Taking turns with 2 other builds");
    expect(waitLine({ reason: "pacing", cause: "shared", ahead: 1 }, 0)).toBe("Taking turns with 1 other build");
  });
});
