import { PackSchema } from "@learning-os/schema";
import { describe, expect, it } from "vitest";
import sample from "@/packs/samples/sample-math-8.json";
import { event, stateFrom } from "@/study/testing";
import { buildCatalog, findTopic, intentTask, INTENTS, parseAnswer, planIntent, type IntentContext } from "./intents";

const pack = PackSchema.parse(sample);
const NOW = 1_700_000_000_000;
const DAY = 86_400_000;
const ctx: IntentContext = { workspaceId: "w", pathname: "/w/w/today", hasTeacherTests: false };
const BASE = "/w/w/packs/sample-math-8";

const fresh = buildCatalog([{ workspaceId: "w", pack, state: stateFrom([]) }], NOW);
const started = buildCatalog(
  [
    {
      workspaceId: "w",
      pack,
      state: stateFrom([
        event({ type: "explained", conceptId: "variables-expressions", ts: NOW - 3 * DAY }),
        event({ type: "answered", conceptId: "one-step-equations", questionId: "q-one-add", outcome: "incorrect", ts: NOW - 3 * DAY + 1000 }),
      ]),
    },
  ],
  NOW,
);

describe("parseAnswer", () => {
  const ids = [...INTENTS.map((i) => i.id), "app-today"];
  it("takes the first whole id the model said, whatever it wrapped around it", () => {
    expect(parseAnswer("quiz", ids)).toBe("quiz");
    expect(parseAnswer("Action: Quiz.", ids)).toBe("quiz");
    expect(parseAnswer("app-today\n", ids)).toBe("app-today");
  });
  it("never finds an id inside another word, and treats none as no action", () => {
    expect(parseAnswer("quizzical", ids)).toBeNull();
    expect(parseAnswer("none", ids)).toBeNull();
    expect(parseAnswer("", ids)).toBeNull();
  });
});

describe("intentTask", () => {
  it("is a device-first classify task that never waits in the queue and lists every action once", () => {
    const task = intentTask("quiz me on fractions", [{ id: "app-today", label: "Today" }]);
    expect(task.kind).toBe("classify");
    expect(task.queueIfOffline).toBe(false);
    for (const intent of INTENTS) expect(task.system).toContain(`${intent.id}:`);
    expect(task.system).toContain("app-today: Today");
    expect(task.parts).toEqual([{ type: "text", text: "quiz me on fractions" }]);
  });
  it("sends the request words only: no study data goes into the prompt", () => {
    expect(JSON.stringify(intentTask("quiz me on x"))).not.toContain("variables-expressions");
  });
});

describe("findTopic", () => {
  it("finds the concept a request names, ignoring filler words and plurals", () => {
    const topic = findTopic("quiz me on solving two step equation", fresh);
    expect(topic).toMatchObject({ kind: "concept", concept: { id: "two-step-equations" } });
    expect(findTopic("explain word problem please", fresh)).toMatchObject({ kind: "concept", concept: { id: "equation-word-problems" } });
  });
  it("finds a pack by its title when no concept is named", () => {
    expect(findTopic("open linear stuff", fresh)).toMatchObject({ kind: "pack" });
  });
  it("guesses nothing when the words are about something the learner does not have", () => {
    expect(findTopic("quiz me on photosynthesis", fresh)).toBeNull();
    expect(findTopic("quiz me", fresh)).toBeNull();
    expect(findTopic("anything", [])).toBeNull();
  });
});

describe("planIntent", () => {
  it("quiz on a named concept opens that concept's practice; with no topic, the pack in use", () => {
    expect(planIntent("quiz", "quiz me on two-step equations", started, ctx)).toEqual({
      ok: true,
      action: { intent: "quiz", label: "Quiz me on Solving two-step equations", to: `${BASE}/practice/two-step-equations`, usesAi: false },
    });
    expect(planIntent("quiz", "quiz me on photosynthesis", started, ctx)).toMatchObject({ ok: true, action: { to: `${BASE}/practice` } });
  });

  it("weak concepts opens Progress when there are some, and says so plainly when there are none", () => {
    expect(planIntent("weak", "open my weak concepts", started, ctx)).toMatchObject({ ok: true, action: { to: "/w/w/progress" } });
    expect(planIntent("weak", "open my weak concepts", fresh, ctx)).toMatchObject({ ok: false, reason: expect.stringContaining("Nothing is weak") });
  });

  it("cards go to the cards of a pack with some due, and say when none are", () => {
    expect(planIntent("cards", "review my cards", fresh, ctx)).toMatchObject({ ok: false });
  });

  it("a practice test asks first, because answering it changes progress", () => {
    const planned = planIntent("test", "start a test", started, ctx);
    expect(planned).toMatchObject({ ok: true, action: { to: `${BASE}/practice`, confirm: expect.stringContaining("count toward your progress") } });
  });

  it("a learner in a class workspace is taken to the tests from their teacher", () => {
    expect(planIntent("test", "start a test", started, { ...ctx, hasTeacherTests: true })).toMatchObject({ ok: true, action: { to: "/w/w/today", label: "Open my tests" } });
  });

  it("explain simpler stays on the page being read and uses AI; elsewhere it opens the concept in use", () => {
    const reading = planIntent("simpler", "explain this passage simpler", started, { ...ctx, pathname: `${BASE}/learn/two-step-equations` });
    expect(reading).toMatchObject({ ok: true, action: { to: `${BASE}/learn/two-step-equations?explain=simpler`, usesAi: true } });
    const elsewhere = planIntent("simpler", "explain this passage simpler", started, ctx);
    expect(elsewhere).toMatchObject({ ok: true, action: { usesAi: true } });
    expect(elsewhere.ok && elsewhere.action.to).toMatch(/\/learn\/[a-z-]+\?explain=simpler$/);
  });

  it("the map opens the pack's map", () => {
    expect(planIntent("map", "show the map", fresh, ctx)).toMatchObject({ ok: true, action: { to: `${BASE}/map` } });
  });

  it("with no packs on the device every study request says so instead of guessing", () => {
    for (const intent of INTENTS) expect(planIntent(intent.id, "anything", [], ctx)).toMatchObject({ ok: false, reason: expect.stringContaining("don't have a pack") });
  });
});
