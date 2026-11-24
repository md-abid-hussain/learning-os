import { beforeEach, describe, expect, it } from "vitest";
import { dbNameFor, setActiveWorkspace, setDeviceOwner } from "@/data/device";
import { canSyncRecords } from "./learnerSync";

describe("canSyncRecords", () => {
  beforeEach(() => localStorage.clear());

  it("syncs only the signed-in person's own Personal database", () => {
    setDeviceOwner({ uid: "u1", guest: false }, dbNameFor("u1"));
    expect(canSyncRecords("u1", dbNameFor("u1"))).toBe(true);
  });

  it("never reads the previous person's database for the person who just signed in", () => {
    setDeviceOwner({ uid: "u1", guest: false }, dbNameFor("u1"));
    // u2 signed in; the page still has u1's database open until it reloads.
    expect(canSyncRecords("u2", dbNameFor("u1"))).toBe(false);
    // The device owner is not updated yet either.
    expect(canSyncRecords("u2", dbNameFor("u2"))).toBe(false);
  });

  it("does not sync a group workspace's database", () => {
    setDeviceOwner({ uid: "u1", guest: false }, dbNameFor("u1"));
    setActiveWorkspace("u1", "w_class");
    expect(canSyncRecords("u1", `${dbNameFor("u1")}-w-w_class`)).toBe(false);
  });
});
