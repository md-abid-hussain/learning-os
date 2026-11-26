import { describe, expect, it } from "vitest";
import { showOfflineNotice } from "./notice";

describe("showOfflineNotice", () => {
  it("warns before a question is sent when the device model is not ready", () => {
    expect(showOfflineNotice("unsupported", undefined)).toBe(true);
    expect(showOfflineNotice("downloadable", "thinking")).toBe(true);
  });
  it("is silent when the device can answer", () => expect(showOfflineNotice("ready", undefined)).toBe(false));
  it("steps aside once the thread already says why the tutor could not answer", () => {
    expect(showOfflineNotice("unsupported", "failed")).toBe(false);
  });
});
