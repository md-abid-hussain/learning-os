import { describe, expect, it } from "vitest";
import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import {
  groupIntoSessions,
  replay,
  sessionIdFor,
  summarise,
  type SessionBatch,
} from "@learning-os/learner-model";
import { EventBatchSchema, ProgressDocSchema, StudyEventSchema, type StudyEvent } from "@learning-os/schema";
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

  it("session ids with characters the learner model replaces are still ordinary ids", () => {
    expect(sessionIdFor("dev ice/1", "e:1")).toBe("s_dev_ice_1_e_1");
    expect(sessionIdFor("a.b", "c-d")).toBe("s_a.b_c-d");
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
    const document = { ...summary, uid: "lena", updatedAt: serverTimestamp() };
    expect(ProgressDocSchema.safeParse({ ...document, updatedAt: { _methodName: "serverTimestamp" } }).success).toBe(true);
    // The pack must exist in the workspace and be readable by the learner; the seed has `pubpack`.
    await assertSucceeds(
      setDoc(doc(dbFor("learner"), `workspaces/${W}/progress/lena_pubpack`), { ...document, packId: "pubpack", asOf: Date.now(), lastActive: Date.now() }),
    );
  });

  it("a summary with nothing recorded yet (lastActive null) is accepted", async () => {
    const empty = summarise(replay([], { packId: "pubpack" }), Date.now());
    expect(empty.lastActive).toBeNull();
    await assertSucceeds(setDoc(doc(dbFor("learner"), `workspaces/${W}/progress/lena_pubpack`), { ...empty, uid: "lena", updatedAt: serverTimestamp() }));
  });

  it("teachers read it, and the summary carries no free text, answers or question ids", async () => {
    const summary = summarise(replay(events(), { packId: "pubpack" }), Date.now());
    await setDoc(doc(dbFor("learner"), `workspaces/${W}/progress/lena_pubpack`), { ...summary, uid: "lena", updatedAt: serverTimestamp() });
    const seen = (await getDoc(doc(dbFor("teacher"), `workspaces/${W}/progress/lena_pubpack`))).data();
    expect(Object.keys(seen!).sort()).toEqual(["asOf", "counts", "lastActive", "mastery", "modelVersion", "packId", "uid", "updatedAt", "v"]);
    expect(JSON.stringify(seen)).not.toMatch(/q1|q2|questionId/);
  });
});
