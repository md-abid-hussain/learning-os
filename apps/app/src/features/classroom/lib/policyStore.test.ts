import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearMeter } from "@/kernel/shareMeter";
import { getEnv, setPolicyProvider } from "@/kernel/runtime";
import { cloudLimitReached, cloudRunsLeft, normalizePolicy } from "./policy";
import { classesOfPack, forgetClass, rememberClassPack } from "./classPackRegistry";
import { activeClassId, adoptCachedPolicy, cacheKey, dropUnownedPolicyCache, readCachedPolicy, classCloudToday, clearPolicies, getClassPolicy, kernelPolicy, noteCloudRun, pruneOldCounters, seedFromCache, setClassPolicy, setPolicyOwner } from "./policyStore";

const at = (pathname: string, search = "") => ({ pathname, search });

beforeEach(() => {
  clearMeter();
  clearPolicies();
  setPolicyOwner("u1");
  localStorage.clear();
});
afterEach(() => setPolicyProvider(null));

describe("normalizePolicy", () => {
  it("keeps a good policy and falls back to the defaults for anything else", () => {
    expect(normalizePolicy({ allowLinkSharing: true, deviceOnly: true, cloudCallsPerLearnerPerDay: 5, linkSharingBy: "admins" })).toEqual({ allowLinkSharing: true, deviceOnly: true, cloudCallsPerLearnerPerDay: 5, linkSharingBy: "admins" });
    for (const bad of [undefined, null, "x", { deviceOnly: true }, { allowLinkSharing: true, deviceOnly: true, cloudCallsPerLearnerPerDay: 0 }]) expect(normalizePolicy(bad)).toEqual({ allowLinkSharing: false, deviceOnly: false });
  });
});

describe("the daily cloud limit", () => {
  const p = { allowLinkSharing: false, deviceOnly: false, cloudCallsPerLearnerPerDay: 3 };
  it("holds learners only, and counts down", () => {
    expect(cloudLimitReached(p, "learner", 3)).toBe(true);
    expect(cloudLimitReached(p, "teacher", 99)).toBe(false);
    expect(cloudRunsLeft(p, "learner", 1)).toBe(2);
    expect(cloudRunsLeft(p, "owner", 1)).toBeNull();
  });
});

describe("which class a screen belongs to", () => {
  it("reads the class from the class pages, a class course, and an assigned unit", () => {
    expect(activeClassId(at("/classroom", "?c=w1"))).toBe("w1");
    expect(activeClassId(at("/classroom/test/t1", "?c=w2"))).toBe("w2");
    expect(activeClassId(at("/course/class-w3"))).toBe("w3");
    rememberClassPack("u1", "pack-a", "w4");
    expect(activeClassId(at("/study/pack-a/practice"))).toBe("w4");
    expect(activeClassId(at("/study/own-pack"))).toBeNull();
    expect(activeClassId(at("/library"))).toBeNull();
  });
});

describe("what the Kernel sees", () => {
  it("is device-only only while working on a device-only class, and never for a person's own work", () => {
    setClassPolicy("w1", "learner", { allowLinkSharing: false, deviceOnly: true });
    expect(kernelPolicy("w1")).toEqual({ policyDeviceOnly: true, cloudBudgetExhausted: false });
    setClassPolicy("open", "learner", { allowLinkSharing: false, deviceOnly: false });
    expect(kernelPolicy("open")).toEqual({ policyDeviceOnly: false, cloudBudgetExhausted: false });
    expect(kernelPolicy(null)).toEqual({ policyDeviceOnly: false, cloudBudgetExhausted: false });
  });

  it("exhausts the cloud budget for a learner once the class limit is used, through the Kernel env", () => {
    setClassPolicy("w1", "learner", { allowLinkSharing: false, deviceOnly: false, cloudCallsPerLearnerPerDay: 2 });
    setPolicyProvider(() => kernelPolicy("w1"));
    expect(getEnv().cloudBudgetExhausted).toBe(false);
    noteCloudRun("w1");
    noteCloudRun("other-class"); // another class's runs do not count against this one
    noteCloudRun(null);
    expect(getEnv().cloudBudgetExhausted).toBe(false);
    noteCloudRun("w1");
    expect(classCloudToday("w1")).toBe(2);
    expect(getEnv().cloudBudgetExhausted).toBe(true);
    setClassPolicy("w1", "teacher", { allowLinkSharing: false, deviceOnly: false, cloudCallsPerLearnerPerDay: 2 });
    expect(getEnv().cloudBudgetExhausted).toBe(false);
  });

  it("puts device-only into the Kernel env", () => {
    setClassPolicy("w1", "learner", { allowLinkSharing: false, deviceOnly: true });
    setPolicyProvider(() => kernelPolicy("w1"));
    expect(getEnv().policyDeviceOnly).toBe(true);
    setPolicyProvider(null);
    expect(getEnv().policyDeviceOnly).toBe(false);
  });
});

import { createKernel, type Env, type Task } from "@learning-os/kernel";
import { stampPolicy } from "@/kernel/runtime";

describe("a task made on a device-only class stays device-only after the person leaves", () => {
  const open: Env = { platform: "web", online: true, device: "unavailable", deviceSpeed: "unknown", policyDeviceOnly: false, cloudBudgetExhausted: false, routePref: "auto", starts: {} } as never;
  const task = (): Task => ({ kind: "chat", parts: [{ type: "text", text: "Explain the first unit" }] }) as never;

  it("marks the task when it is made, and the mark survives a copy through the queue", () => {
    setClassPolicy("w1", "learner", { allowLinkSharing: false, deviceOnly: true });
    setPolicyProvider(() => kernelPolicy("w1"));
    const stamped = JSON.parse(JSON.stringify(stampPolicy(task()))) as Task;
    expect(stamped.privacy).toBe("device-only");
    setPolicyProvider(() => kernelPolicy(null)); // the person has left the class page
    expect(stampPolicy(task()).privacy).toBeUndefined();
    // Run later, with the policy no longer in the environment: the Kernel still keeps it off the cloud.
    const kernel = createKernel({ adapter: {} as never, env: () => open });
    const free = kernel.plan(task());
    const kept = kernel.plan(stamped);
    expect(JSON.stringify(free)).toContain("cloud");
    expect(JSON.stringify(kept)).not.toContain('"target":"cloud"');
  });

  it("treats a class whose policy was never read as device-only (fails closed)", () => {
    expect(kernelPolicy("never-seen").policyDeviceOnly).toBe(true);
    expect(kernelPolicy(null).policyDeviceOnly).toBe(false);
  });

  it("a unit build task made on the class screen is marked the same way (the stamp does not depend on the task kind)", () => {
    setClassPolicy("w1", "learner", { allowLinkSharing: false, deviceOnly: true });
    setPolicyProvider(() => kernelPolicy("w1"));
    const build = { kind: "unit.build", parts: [{ type: "text", text: "notes" }] } as never as Task;
    expect(stampPolicy(build).privacy).toBe("device-only");
  });
});

describe("housekeeping of the class cache", () => {
  it("removes the cloud counters of earlier days and keeps today's", () => {
    const now = new Date(2026, 10, 25, 12).getTime();
    localStorage.setItem("los.classcloud.u1.c1.2026-11-24", "4");
    localStorage.setItem("los.classcloud.u1.c1.2026-11-25", "2");
    localStorage.setItem("other.key", "x");
    pruneOldCounters(now);
    expect(localStorage.getItem("los.classcloud.u1.c1.2026-11-24")).toBeNull();
    expect(localStorage.getItem("los.classcloud.u1.c1.2026-11-25")).toBe("2");
    expect(localStorage.getItem("other.key")).toBe("x");
  });

  it("puts the policies kept on this device in memory before the class list loads, as the strictest role, then the list corrects the role", () => {
    localStorage.setItem(cacheKey("c1", "u1"), JSON.stringify({ allowLinkSharing: false, deviceOnly: true }));
    expect(getClassPolicy("c1")).toBeUndefined();
    seedFromCache();
    expect(getClassPolicy("c1")).toMatchObject({ role: "learner", policy: { deviceOnly: true } });
    adoptCachedPolicy("c1", "teacher");
    expect(getClassPolicy("c1")?.role).toBe("teacher");
  });
});

describe("forgetClass", () => {
  it("takes a class out of every pack's list, and removes a pack left with none", () => {
    rememberClassPack("u1", "p1", "a");
    rememberClassPack("u1", "p1", "b");
    rememberClassPack("u1", "p2", "a");
    rememberClassPack("u2", "p1", "a");
    forgetClass("u1", "a");
    expect(classesOfPack("u1", "p1")).toEqual(["b"]);
    expect(classesOfPack("u1", "p2")).toEqual([]);
    expect(classesOfPack("u2", "p1")).toEqual(["a"]);
  });
});

describe("the policy cache is per person", () => {
  const device = { allowLinkSharing: false, deviceOnly: true };
  it("keeps one person's cached policy from another on the same device", () => {
    setClassPolicy("c1", "learner", device);
    expect(readCachedPolicy("c1")).toMatchObject({ deviceOnly: true });
    setPolicyOwner(null);
    setPolicyOwner("u2");
    expect(readCachedPolicy("c1")).toBeNull();
    expect(getClassPolicy("c1")).toBeUndefined();
    seedFromCache();
    expect(getClassPolicy("c1")).toBeUndefined();
    // And u2 still fails closed for a class whose policy it never saw: nothing is cached for it, so the Kernel treats it as device-only.
    expect(kernelPolicy("c1")).toMatchObject({ policyDeviceOnly: true });
    setPolicyOwner(null);
    setPolicyOwner("u1");
    expect(readCachedPolicy("c1")).toMatchObject({ deviceOnly: true });
  });
  it("removes policies kept in the old, person-less form", () => {
    localStorage.setItem("los.classpolicy.oldclass", JSON.stringify(device));
    localStorage.setItem(cacheKey("c1", "u1"), JSON.stringify(device));
    dropUnownedPolicyCache();
    expect(localStorage.getItem("los.classpolicy.oldclass")).toBeNull();
    expect(localStorage.getItem(cacheKey("c1", "u1"))).not.toBeNull();
  });
});
