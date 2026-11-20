import { describe, expect, it } from "vitest";
import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import {
  groupIntoSessions,
  replay,
  restore,
  sessionIdFor,
  snapshot,
  summarise,
  type SessionBatch,
} from "@learning-os/learner-model";
import { EventBatchSchema, LearnerStateSchema, ProgressDocSchema, StudyEventSchema, type StudyEvent } from "@learning-os/schema";
import { W, assertFails, assertSucceeds, dbFor, eventsData, useRulesEnvironment } from "./harness";

/**
 * The data layer against the real learner model: its session ids, events (with the flashcard `rating`)
 * and `ProgressSummary` must be accepted by the schemas and by the rules, written the way a Firestore
 * transport would write them.
 */
useRulesEnvironment("demo-learning-os-learner-model");

const T0 = Date.UTC(2026, 10, 20, 9, 0, 0);
const DEVICE = "0b1f6a1c-5d8e-4f0a-9c1d-2e3f4a5b6c7d"; // a UUID, like a real device id
const eid = (n: number) => `1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4b${String(n).padStart(2, "0")}`;

function events(): StudyEvent[] {
  const raw = [
    { type: "explained", conceptId: "balance", outcome: "none" },
    { type: "answered", conceptId: "balance", questionId: "q1", outcome: "incorrect", confidence: 0.8, durationMs: 9000 },
    { type: "hint_used", conceptId: "balance", questionId: "q1", outcome: "none" },
    { type: "answered", conceptId: "balance", questionId: "q1", outcome: "correct", confidence: 0.9 },
    { type: "card_reviewed", conceptId: "balance", questionId: "q1", outcome: "correct", rating: 3 },
    { type: "card_reviewed", conceptId: "isolate", questionId: "q2", outcome: "partial", rating: 2 },
  ] as const;
  return raw.map((e, i) =>
    StudyEventSchema.parse({ v: 1, id: eid(i), ts: T0 + i * 1000, deviceId: DEVICE, packId: "algebra-1", ...e }),
  );
}

/** The document a Firestore transport writes for a session. */
function sessionDoc(session: SessionBatch) {
  return {
    schemaVersion: 1,
    deviceId: session.deviceId,
    startedAt: session.startedAt,
    endedAt: session.endedAt,
    events: session.events,
    eventCount: session.events.length,
    createdAt: serverTimestamp(),
  };
}

describe("study sessions from the learner model", () => {
  it("accepts the learner model's session id (long, with dots) and events that carry a rating", async () => {
    const [session] = groupIntoSessions(events());
    expect(session).toBeDefined();
    const batch = session!;
    expect(batch.id.length).toBeGreaterThan(64); // longer than a UUID-only id would allow
    expect(batch.events.some((e) => e.rating === 3)).toBe(true);
    // The schema (as the client sees it) and the rules agree.
    expect(EventBatchSchema.safeParse({ ...sessionDoc(batch), createdAt: { _methodName: "serverTimestamp" } }).success).toBe(true);
    await assertSucceeds(setDoc(doc(dbFor("learner"), `users/lena/events/${batch.id}`), sessionDoc(batch)));
    const stored = (await getDoc(doc(dbFor("learner"), `users/lena/events/${batch.id}`))).data();
    expect(stored?.events).toHaveLength(6);
    expect(stored?.events[4].rating).toBe(3);
  });

  it("session ids with characters the learner model replaces are still ordinary ids, and a dot is accepted", async () => {
    expect(sessionIdFor("dev ice/1", "e:1")).toBe("s_dev_ice_1_e_1");
    const dotted = sessionIdFor("a.b", "c-d");
    expect(dotted).toBe("s_a.b_c-d");
    const [session] = groupIntoSessions(events());
    await assertSucceeds(setDoc(doc(dbFor("learner"), `users/lena/events/${dotted}`), sessionDoc(session!)));
    // The longest ids the schema allows still fit the rule: s_ + 64 + _ + 64.
    // ...and the shortest id the learner model can produce is accepted too.
    expect(sessionIdFor("d1", "e1")).toBe("s_d1_e1");
    await assertSucceeds(setDoc(doc(dbFor("learner"), "users/lena/events/s_d1_e1"), sessionDoc(session!)));
    const longest = sessionIdFor("d".repeat(64), "e".repeat(64));
    expect(longest.length).toBe(131);
    await assertSucceeds(setDoc(doc(dbFor("learner"), `users/lena/events/${longest}`), sessionDoc(session!)));
  });

  it("the event schema bounds ids so a session id always fits (64 + 64 characters)", () => {
    const e = events()[0]!;
    expect(StudyEventSchema.safeParse({ ...e, id: "x".repeat(65) }).success).toBe(false);
    expect(StudyEventSchema.safeParse({ ...e, deviceId: "x".repeat(65) }).success).toBe(false);
  });

  it("refuses a second write of the same session id (so the transport must check first, see the PR)", async () => {
    const [session] = groupIntoSessions(events());
    const ref = doc(dbFor("learner"), `users/lena/events/${session!.id}`);
    await assertSucceeds(setDoc(ref, sessionDoc(session!)));
    await assertFails(setDoc(ref, sessionDoc(session!)));
    // What the transport does instead: read the document; if it exists the upload is already done.
    expect((await getDoc(ref)).exists()).toBe(true);
  });

  it("a rating outside 1 to 4 is caught by the schema (the rules cannot look inside the list)", () => {
    const bad = { ...events()[4]!, rating: 5 };
    expect(StudyEventSchema.safeParse(bad).success).toBe(false);
  });

  it("the eventsData fixture used elsewhere is a valid batch for the schema too", () => {
    expect(EventBatchSchema.safeParse({ ...eventsData(2), createdAt: { _methodName: "serverTimestamp" } }).success).toBe(true);
  });
});

describe("progress summary from the learner model", () => {
  it("a real ProgressSummary, plus uid and updatedAt, is accepted by the schema and the rules", async () => {
    const state = replay(events(), { packId: "algebra-1" });
    const summary = summarise(state, T0 + 60_000);
    expect(Object.keys(summary.mastery)).toEqual(["balance", "isolate"]);
    const document = { ...summary, uid: "lena", updatedAt: serverTimestamp() };
    expect(ProgressDocSchema.safeParse({ ...document, updatedAt: { _methodName: "serverTimestamp" } }).success).toBe(true);
    // The pack must exist in the workspace and be readable by the learner; the seed has `pubpack`.
    await assertSucceeds(setDoc(doc(dbFor("learner"), `workspaces/${W}/progress/lena_pubpack`), { ...document, packId: "pubpack" }));
  });

  it("a summary from a device whose clock is an hour fast is still accepted", async () => {
    const fastClock = Date.now() + 3_600_000;
    const state = replay(
      events().map((e, i) => ({ ...e, ts: fastClock + i * 1000 })),
      { packId: "algebra-1" },
    );
    const summary = summarise(state, fastClock + 60_000);
    expect(summary.lastActive).toBeGreaterThan(Date.now());
    await assertSucceeds(
      setDoc(doc(dbFor("learner"), `workspaces/${W}/progress/lena_pubpack`), { ...summary, packId: "pubpack", uid: "lena", updatedAt: serverTimestamp() }),
    );
  });

  it("a summary with nothing recorded yet (lastActive null) is accepted", async () => {
    const empty = summarise(replay([], { packId: "pubpack" }), Date.now());
    expect(empty.lastActive).toBeNull();
    await assertSucceeds(setDoc(doc(dbFor("learner"), `workspaces/${W}/progress/lena_pubpack`), { ...empty, uid: "lena", updatedAt: serverTimestamp() }));
  });

  it("teachers read it, and the summary carries no free text, answers or question ids", async () => {
    const summary = { ...summarise(replay(events(), { packId: "algebra-1" }), Date.now()), packId: "pubpack" };
    expect(Object.keys(summary.mastery).length).toBeGreaterThan(0);
    await setDoc(doc(dbFor("learner"), `workspaces/${W}/progress/lena_pubpack`), { ...summary, uid: "lena", updatedAt: serverTimestamp() });
    const seen = (await getDoc(doc(dbFor("teacher"), `workspaces/${W}/progress/lena_pubpack`))).data();
    expect(Object.keys(seen!).sort()).toEqual(["asOf", "counts", "lastActive", "mastery", "modelVersion", "packId", "uid", "updatedAt", "v"]);
    expect(JSON.stringify(seen)).not.toMatch(/q1|q2|questionId/);
  });
});

describe("state snapshot from the learner model", () => {
  const key = `${W}~algebra-1`;

  it("stores a real Snapshot, reads it back, and the learner model can restore from it", async () => {
    const all = events();
    const early = replay(all.slice(0, 3), { packId: "algebra-1" });
    const snap = snapshot(early);
    const document = { packId: "algebra-1", workspaceId: W, snapshot: snap, cursor: "5", schemaVersion: 1, updatedAt: serverTimestamp() };
    expect(LearnerStateSchema.safeParse({ ...document, updatedAt: { _methodName: "serverTimestamp" } }).success).toBe(true);
    const ref = doc(dbFor("learner"), `users/lena/state/${key}`);
    await assertSucceeds(setDoc(ref, document));
    const stored = (await getDoc(ref)).data();
    const restored = restore(stored!.snapshot, all.slice(3), { tzOffsetMinutes: early.config.tzOffsetMinutes });
    expect(restored).toEqual(replay(all, { packId: "algebra-1", tzOffsetMinutes: early.config.tzOffsetMinutes }));
  });

  it("stores the snapshot of a pack with no events yet (watermark null)", async () => {
    const empty = snapshot(replay([], { packId: "algebra-1" }));
    expect(empty.eventWatermark).toBeNull();
    const document = { packId: "algebra-1", workspaceId: W, snapshot: empty, schemaVersion: 1, updatedAt: serverTimestamp() };
    expect(LearnerStateSchema.safeParse({ ...document, updatedAt: { _methodName: "serverTimestamp" } }).success).toBe(true);
    await assertSucceeds(setDoc(doc(dbFor("learner"), `users/lena/state/${key}`), document));
  });
});
