// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PolicyNotice } from "@/components/PolicyNotice";
import { clearMeter, recordTrace } from "@/ai/shareMeter";
import { storage } from "@/lib/storage";
import { cloudLimitReached, cloudRunsLeft, normalizePolicy } from "./policy";
import { cacheKey, clearPolicyState, followWorkspace, kernelPolicy, readCachedPolicy, setWorkspacePolicy } from "./policyStore";

const cloudRun = () => recordTrace({ target: "cloud", kind: "solve", fellBack: false, reason: "needs-cloud-capability", startedAt: Date.now() } as never);

beforeEach(() => {
  clearMeter();
  clearPolicyState();
  storage.remove(cacheKey("g1"));
});
afterEach(cleanup);

describe("normalizePolicy", () => {
  it("keeps a good policy and falls back to the defaults for anything else", () => {
    expect(normalizePolicy({ allowLinkSharing: true, deviceOnly: true, cloudCallsPerLearnerPerDay: 5, linkSharingBy: "admins" })).toEqual({ allowLinkSharing: true, deviceOnly: true, cloudCallsPerLearnerPerDay: 5, linkSharingBy: "admins" });
    for (const bad of [undefined, null, "x", { deviceOnly: true }, { allowLinkSharing: true, deviceOnly: true, cloudCallsPerLearnerPerDay: 0 }, { allowLinkSharing: true, deviceOnly: true, extra: 1 }]) {
      expect(normalizePolicy(bad)).toEqual({ allowLinkSharing: false, deviceOnly: false });
    }
  });
});

describe("the daily cloud limit", () => {
  const p = { allowLinkSharing: false, deviceOnly: false, cloudCallsPerLearnerPerDay: 3 };
  it("applies to learners only and is reached at the limit", () => {
    expect(cloudLimitReached(p, "learner", 2)).toBe(false);
    expect(cloudLimitReached(p, "learner", 3)).toBe(true);
    expect(cloudLimitReached(p, "teacher", 99)).toBe(false);
    expect(cloudLimitReached({ ...p, cloudCallsPerLearnerPerDay: undefined }, "learner", 99)).toBe(false);
    expect(cloudRunsLeft(p, "learner", 5)).toBe(0);
    expect(cloudRunsLeft(p, "admin", 0)).toBeNull();
  });
});

describe("what the Kernel sees", () => {
  it("is open by default and in a Personal workspace, whatever was stored for others", () => {
    followWorkspace("p_me", "owner", true);
    expect(kernelPolicy()).toEqual({ policyDeviceOnly: false, cloudBudgetExhausted: false });
  });
  it("is device-only when the workspace says so", () => {
    followWorkspace("g1", "learner", false);
    setWorkspacePolicy("g1", { allowLinkSharing: false, deviceOnly: true });
    expect(kernelPolicy().policyDeviceOnly).toBe(true);
  });
  it("marks the budget used up once the learner's cloud runs today reach the limit, and not before", () => {
    followWorkspace("g1", "learner", false);
    setWorkspacePolicy("g1", { allowLinkSharing: false, deviceOnly: false, cloudCallsPerLearnerPerDay: 2 });
    cloudRun();
    expect(kernelPolicy().cloudBudgetExhausted).toBe(false);
    cloudRun();
    expect(kernelPolicy().cloudBudgetExhausted).toBe(true);
    // The next day starts again from zero.
    expect(kernelPolicy(Date.now() + 36 * 3_600_000).cloudBudgetExhausted).toBe(false);
  });
  it("never limits a Teacher", () => {
    followWorkspace("g1", "teacher", false);
    setWorkspacePolicy("g1", { allowLinkSharing: false, deviceOnly: false, cloudCallsPerLearnerPerDay: 1 });
    cloudRun();
    cloudRun();
    expect(kernelPolicy().cloudBudgetExhausted).toBe(false);
  });
  it("ignores a policy that arrives for a workspace that is no longer open", () => {
    followWorkspace("g1", "learner", false);
    setWorkspacePolicy("other", { allowLinkSharing: false, deviceOnly: true });
    expect(kernelPolicy().policyDeviceOnly).toBe(false);
  });
});

describe("the policy kept on this device", () => {
  it("keeps a device-only workspace device-only when it is opened offline", () => {
    followWorkspace("g1", "learner", false);
    setWorkspacePolicy("g1", { allowLinkSharing: false, deviceOnly: true });
    clearPolicyState();
    followWorkspace("g1", "learner", false);
    expect(kernelPolicy().policyDeviceOnly).toBe(true);
  });
  it("tolerates a corrupt stored value", () => {
    storage.set(cacheKey("g1"), "{not json");
    expect(readCachedPolicy("g1")).toBeNull();
    storage.set(cacheKey("g1"), JSON.stringify({ deviceOnly: "yes" }));
    expect(readCachedPolicy("g1")).toEqual({ allowLinkSharing: false, deviceOnly: false });
  });
});

describe("the notice a person sees", () => {
  it("says what is switched off under device-only, and says it for builders too", () => {
    followWorkspace("g1", "learner", false);
    act(() => setWorkspacePolicy("g1", { allowLinkSharing: false, deviceOnly: true }));
    render(<PolicyNotice where="learn" />);
    expect(screen.getByTestId("policy-notice").textContent).toMatch(/keeps AI on this device/);
    expect(screen.getByTestId("policy-notice").textContent).toMatch(/Snap & Solve/);
    cleanup();
    render(<PolicyNotice where="build" />);
    expect(screen.getByTestId("policy-notice").textContent).toMatch(/PDF and photo pack builds/);
  });
  it("counts down the runs left and then says the allowance is used", () => {
    followWorkspace("g1", "learner", false);
    act(() => setWorkspacePolicy("g1", { allowLinkSharing: false, deviceOnly: false, cloudCallsPerLearnerPerDay: 2 }));
    render(<PolicyNotice where="learn" />);
    expect(screen.getByTestId("policy-notice").textContent).toMatch(/2 cloud runs left today/);
    act(() => cloudRun());
    expect(screen.getByTestId("policy-notice").textContent).toMatch(/1 cloud run left/);
    act(() => cloudRun());
    expect(screen.getByTestId("policy-notice").textContent).toMatch(/used today's cloud allowance/);
  });
  it("shows nothing when no policy changes anything, or while it is still loading", () => {
    followWorkspace("g1", "learner", false);
    const { container } = render(<PolicyNotice where="learn" />);
    expect(container.textContent).toBe("");
    act(() => setWorkspacePolicy("g1", { allowLinkSharing: true, deviceOnly: false }));
    expect(container.textContent).toBe("");
    vi.restoreAllMocks();
  });
});
