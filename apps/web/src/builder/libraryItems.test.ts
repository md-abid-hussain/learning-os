import { describe, expect, it } from "vitest";
import type { BuilderJob } from "@/ai/buildStore";
import type { PackSummary } from "@/packs/repository";
import { inTab, libraryItems, matches } from "./libraryItems";

const pack = (over: Partial<PackSummary>): PackSummary => ({ workspaceId: "w", packId: "p", version: 1, title: "Linear equations", subjectProfile: "x", level: "Grade 8", language: "English", conceptCount: 3, questionCount: 9, origin: "local", savedAt: 0, ...over });
const job = (over: Partial<BuilderJob>): BuilderJob => ({ id: "j", workspaceId: "w", kind: "build", title: "Ratios", profileId: "x", level: "Grade 8", language: "English", tier: "standard", steps: { diagrams: true, verify: true }, createdAt: 0, updatedAt: 0, ...over });
const none = new Map<string, "running">();

describe("libraryItems", () => {
  it("shows a teacher packs, saved forms and builds in progress, but not a build whose pack is already saved", () => {
    const items = libraryItems({
      packs: [pack({ packId: "a", origin: "cloud" }), pack({ packId: "b" })],
      jobs: [job({ id: "b" }), job({ id: "c", kind: "draft" }), job({ id: "d" })],
      builds: new Map([["d", "paused" as const]]),
      teacher: true,
      personal: false,
    });
    expect(items.map((i) => `${i.kind}:${i.id}`)).toEqual(["pack:a", "pack:b", "form:c", "building:d"]);
    expect(items.find((i) => i.id === "d")).toMatchObject({ status: "paused" });
  });
  it("hides a finished build (its pack is the card) and drafts from a learner in a shared workspace", () => {
    const items = libraryItems({ packs: [pack({ packId: "a", origin: "cloud" }), pack({ packId: "b" })], jobs: [job({ id: "e" })], builds: new Map([["e", "complete" as const]]), teacher: false, personal: false });
    expect(items.map((i) => i.id)).toEqual(["a"]);
  });
  it("keeps a person's own drafts in their Personal workspace", () => {
    const items = libraryItems({ packs: [pack({ packId: "b" })], jobs: [], builds: none, teacher: false, personal: true });
    expect(items).toHaveLength(1);
  });
});

describe("tabs and search", () => {
  const items = libraryItems({ packs: [pack({ packId: "a", origin: "cloud" }), pack({ packId: "b", title: "Real numbers" })], jobs: [job({ id: "d" })], builds: none, teacher: true, personal: false });
  it("splits drafts from published", () => {
    expect(items.filter((i) => inTab(i, "drafts")).map((i) => i.id)).toEqual(["b", "d"]);
    expect(items.filter((i) => inTab(i, "published")).map((i) => i.id)).toEqual(["a"]);
  });
  it("searches titles without caring about case", () => {
    expect(items.filter((i) => matches(i, " REAL ")).map((i) => i.id)).toEqual(["b"]);
  });
});
