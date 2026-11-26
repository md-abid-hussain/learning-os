import { describe, expect, it } from "vitest";
import { chromeMajorOf, deviceVerdict } from "./deviceVerdict";

const base = { isPhone: false, chromeMajor: 158, hasApi: true };
describe("deviceVerdict", () => {
  it("says ready, and gives no steps", () => {
    const v = deviceVerdict({ ...base, status: "ready" });
    expect(v.tone).toBe("device");
    expect(v.steps).toBeNull();
  });
  it("downloadable means this browser can run it", () => expect(deviceVerdict({ ...base, status: "downloadable" }).headline).toMatch(/can run Gemma 4/));
  it("a phone is told it uses the cloud", () => expect(deviceVerdict({ ...base, isPhone: true, status: "unsupported" }).tone).toBe("cloud"));
  it("a browser that is not Chrome, or an old Chrome, gets the setup steps", () => {
    expect(deviceVerdict({ ...base, chromeMajor: null, hasApi: false, status: "unsupported" }).steps).not.toBeNull();
    expect(deviceVerdict({ ...base, chromeMajor: 140, status: "unsupported" }).headline).toMatch(/Chrome 140/);
  });
  it("a current Chrome without the flags gets the flags", () => expect(deviceVerdict({ ...base, hasApi: false, status: "unsupported" }).steps?.length).toBeGreaterThan(0));
  it("reads the Chrome major, and not Edge", () => {
    expect(chromeMajorOf("Mozilla/5.0 Chrome/158.0.0.0 Safari/537.36")).toBe(158);
    expect(chromeMajorOf("Mozilla/5.0 Chrome/158.0.0.0 Safari/537.36 Edg/158.0")).toBeNull();
  });
});
