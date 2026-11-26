import { afterEach, describe, expect, it, vi } from "vitest";
import { isOffline } from "./runtime";

/** The app's jobs runtime resumes jobs held for lack of a connection when the browser's `online` event fires. */
describe("jobs and the online event", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("calls resumeOffline once per event, and the runtime treats a missing connection as offline", async () => {
    vi.resetModules();
    const added: string[] = [];
    const spy = vi.spyOn(globalThis, "addEventListener").mockImplementation(((type: string) => void added.push(type)) as never);
    const { getJobs } = await import("./runtime");
    const rt = getJobs();
    const resume = vi.spyOn(rt, "resumeOffline").mockResolvedValue();
    expect(added).toContain("online");
    // Other modules listen for `online` too (the Kernel's runtime): fire every handler, as the browser would.
    for (const call of spy.mock.calls) if (call[0] === "online") (call[1] as () => void)();
    expect(resume).toHaveBeenCalledTimes(1);
  });

  it("holds a network error only while the browser says it is offline", () => {
    const onLine = vi.spyOn(navigator, "onLine", "get");
    onLine.mockReturnValue(false);
    expect(isOffline(new TypeError("Failed to fetch"))).toBe(true);
    expect(isOffline(new Error("bad input"))).toBe(false); // a handler bug is not held
    onLine.mockReturnValue(true);
    expect(isOffline(new TypeError("Failed to fetch"))).toBe(false);
  });
});
