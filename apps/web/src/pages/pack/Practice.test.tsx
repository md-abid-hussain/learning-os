// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { PackSchema } from "@learning-os/schema";
import { createKernel, type Env, type GenerateRequest, type Kernel } from "@learning-os/kernel";
import { createFakeAdapter, testEnv } from "../../../../../packages/kernel/src/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sample from "@/packs/samples/sample-math-8.json";
import { TooltipProvider } from "@/components/ui/tooltip";
import { memoryStudyDeps } from "@/study/testing";
import { usePackState } from "@/study/usePackState";

const world = vi.hoisted(() => ({ kernel: null as Kernel | null, online: true, device: "ready" }));
vi.mock("@/ai/runtime", () => ({
  getKernel: () => world.kernel,
  useRuntime: () => ({ device: world.device, online: world.online }),
  cancelQueued: vi.fn(async () => undefined),
}));

const { Practice } = await import("./Practice");
const { PackProvider } = await import("./PackLayout");

const pack = PackSchema.parse(sample);

beforeEach(() => {
  localStorage.clear();
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false, onchange: null })) as never;
});
afterEach(() => {
  cleanup();
  world.kernel = null;
  world.online = true;
  world.device = "ready";
});

const gradeJson = (marks: number[], confidence: number, feedback = "You did not say what x is.") =>
  JSON.stringify({
    criteria: ["collect-x", "collect-numbers", "solution"].map((id, i) => ({ id, marks: marks[i] ?? 0, reason: `Reason for ${id}.` })),
    feedback,
    confidence,
  });

interface Options {
  env?: Partial<Env>;
  /** Only these questions are in the pack, in this order. */
  only?: string[];
  setId?: string;
  reply?: (request: GenerateRequest, call: number) => string | Error;
}

function setup(options: Options = {}) {
  const env = testEnv(options.env);
  world.online = env.online;
  world.device = env.device;
  const adapter = createFakeAdapter((request, call) => {
    const reply = options.reply?.(request, call) ?? "Think about what is attached to x.";
    return reply instanceof Error ? reply : { text: reply, source: request.mode === "ONLY_IN_CLOUD" || env.device !== "ready" ? "cloud" : "device" };
  });
  world.kernel = createKernel({ adapter, env: () => env, limits: { buckets: false, retry: false } });
  const deps = memoryStudyDeps();
  const usedPack = options.only ? { ...pack, questions: options.only.map((id) => pack.questions.find((q) => q.id === id)!) } : pack;

  function Harness() {
    const study = usePackState(usedPack.id, deps);
    if (study.status !== "ready") return null;
    return (
      <PackProvider
        value={{
          workspaceId: "w",
          stored: { workspaceId: "w", packId: usedPack.id, version: 1, pack: usedPack, origin: "sample", savedAt: 0 },
          pack: usedPack,
          state: study.state,
          record: study.record,
          base: `/w/w/packs/${usedPack.id}`,
        }}
      >
        <Practice />
      </PackProvider>
    );
  }
  render(
    <TooltipProvider>
      <MemoryRouter initialEntries={[`/w/w/packs/${usedPack.id}/practice/${options.setId ?? "variables-expressions"}`]}>
        <Routes>
          <Route path="/w/w/packs/:packId/practice/:setId?" element={<Harness />} />
        </Routes>
      </MemoryRouter>
    </TooltipProvider>,
  );
  return { adapter, deps };
}

const events = async (deps: ReturnType<typeof memoryStudyDeps>) => (await deps.events.readAll(pack.id)).map((e) => ({ type: e.type, questionId: e.questionId, outcome: e.outcome, confidence: e.confidence }));

describe("Practice: multiple choice", () => {
  it("needs a choice, then marks in code with no Kernel call, no badge, one event and a card", async () => {
    const { adapter, deps } = setup();
    expect(await screen.findByRole("heading", { level: 1, name: "Practice: Variables and expressions" })).toBeTruthy();
    expect(screen.getByText("Question 1 of 2")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Check" }));
    expect(screen.getByRole("alert").textContent).toBe("Choose an answer first.");
    expect(await events(deps)).toEqual([]);

    await userEvent.click(screen.getByRole("radio", { name: /B\. 5n \+ 2/ }));
    await userEvent.click(screen.getByRole("button", { name: "Check" }));
    // The screen-reader live region repeats this line after 50 ms, so on a slow machine there are two.
    expect((await screen.findAllByText(/Wrong\. The answer is A,/)).length).toBeGreaterThan(0);
    expect(screen.getByText("Your answer")).toBeTruthy();
    expect(screen.getByText("Correct answer")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Added to your cards" })).toBeTruthy();

    expect(adapter.calls).toHaveLength(0);
    expect(screen.queryByRole("button", { name: /On this device|^Cloud/ })).toBeNull();
    await waitFor(async () => expect(await events(deps)).toEqual([{ type: "answered", questionId: "q-expr-translate", outcome: "incorrect", confidence: 1 }]));
    const log = await deps.events.readAll(pack.id);
    expect(log[0]!.conceptId).toBe("variables-expressions");
  });

  it("chooses with the letter keys only while the options have focus, and Enter checks", async () => {
    setup();
    await screen.findByRole("heading", { level: 1 });
    await userEvent.keyboard("a");
    expect(screen.getAllByRole("radio").every((r) => r.getAttribute("aria-checked") === "false")).toBe(true);
    screen.getAllByRole("radio")[0]!.focus();
    await userEvent.keyboard("a");
    expect(screen.getAllByRole("radio")[0]!.getAttribute("aria-checked")).toBe("true");
    await userEvent.keyboard("{Enter}");
    expect(await screen.findByText("Correct.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Next question" })).toBeTruthy();
  });

  it("shows the pack's hints one at a time, writes a hint_used event for each, and no badge", async () => {
    const { deps } = setup();
    await screen.findByRole("heading", { level: 1 });
    await userEvent.click(screen.getByRole("button", { name: "Show a hint" }));
    const panel = await screen.findByRole("dialog");
    expect(within(panel).getByText(/Hints come from your teacher's pack/)).toBeTruthy();
    expect(within(panel).queryByText(/Translate "twice a number" first/)).toBeNull();

    await userEvent.click(within(panel).getByRole("button", { name: "Show hint 1" }));
    expect(within(panel).getByText(/Translate "twice a number" first/)).toBeTruthy();
    expect(within(panel).queryByRole("button", { name: "Show hint 1" })).toBeNull();
    await userEvent.click(within(panel).getByRole("button", { name: "Show hint 2" }));
    expect(within(panel).getByRole("button", { name: "Show hint 3" })).toBeTruthy();
    expect(within(panel).queryByRole("button", { name: /On this device|^Cloud/ })).toBeNull();

    await waitFor(async () => expect((await events(deps)).filter((e) => e.type === "hint_used")).toHaveLength(2));
  });
});

describe("Practice: numeric", () => {
  const numeric = { only: ["q-expr-evaluate"], setId: "variables-expressions" }; // 3a - 4 when a = 6; the answer is 14

  it("marks a right number correct in code", async () => {
    const { adapter, deps } = setup(numeric);
    await userEvent.type(await screen.findByLabelText("Your answer"), "x = 14{Enter}");
    expect(await screen.findByText("Correct.")).toBeTruthy();
    expect(adapter.calls).toHaveLength(0);
    await waitFor(async () => expect(await events(deps)).toEqual([{ type: "answered", questionId: "q-expr-evaluate", outcome: "correct", confidence: 1 }]));
  });

  it("counts a wrong number once, however often Check is pressed on it", async () => {
    const { deps } = setup(numeric);
    await userEvent.type(await screen.findByLabelText("Your answer"), "13{Enter}");
    await screen.findByText("Not quite.");
    await userEvent.keyboard("{Enter}");
    await userEvent.click(screen.getAllByRole("button", { name: "Check" })[0]!);
    await userEvent.click(screen.getAllByRole("button", { name: "Check" })[0]!);
    expect((await events(deps)).map((e) => `${e.type}:${e.outcome}`)).toEqual(["answered:incorrect"]);
    // A different wrong number is a new attempt.
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await userEvent.type(screen.getByLabelText("Your answer"), "15{Enter}");
    await waitFor(async () => expect((await events(deps)).map((e) => e.outcome)).toEqual(["incorrect", "incorrect"]));
  });

  it("asks for a number when none could be read, and counts nothing", async () => {
    const { deps } = setup(numeric);
    await userEvent.type(await screen.findByLabelText("Your answer"), "three{Enter}");
    expect(screen.getByRole("alert").textContent).toMatch(/couldn't read a number/);
    expect(await events(deps)).toEqual([]);
  });

  it("keeps a wrong number open, and shows a safe device hint with the on-device badge", async () => {
    const { adapter, deps } = setup({ ...numeric, reply: () => "Check which operation comes first: the multiplying or the taking away." });
    await userEvent.type(await screen.findByLabelText("Your answer"), "13{Enter}");
    expect(await screen.findByText("Not quite.")).toBeTruthy();
    expect(screen.getByText("Runs on this device")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Hint for my answer" }));
    expect(await screen.findByText(/Check which operation comes first/)).toBeTruthy();
    expect(await screen.findByRole("button", { name: /On this device/ })).toBeTruthy();
    expect(adapter.calls).toHaveLength(1);
    expect(adapter.calls[0]!.mode).toBe("PREFER_ON_DEVICE");

    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await userEvent.type(screen.getByLabelText("Your answer"), "14{Enter}");
    expect(await screen.findByText("Correct.")).toBeTruthy();
    await waitFor(async () =>
      expect((await events(deps)).map((e) => `${e.type}:${e.outcome}`)).toEqual(["answered:incorrect", "hint_used:none", "answered:correct"]),
    );
  });

  it("never shows a device hint that contains the answer: it shows the pack's next hint instead", async () => {
    const { deps } = setup({ ...numeric, reply: () => "Just compute 3 times 6 and subtract 4 to get 14." });
    await userEvent.type(await screen.findByLabelText("Your answer"), "13{Enter}");
    await userEvent.click(await screen.findByRole("button", { name: "Hint for my answer" }));
    expect(await screen.findByText(/with the number you are given/)).toBeTruthy();
    expect(screen.queryByText(/to get 14/)).toBeNull();
    // The pack's hint is pack text: no badge on it.
    expect(screen.queryByRole("button", { name: /On this device/ })).toBeNull();
    await waitFor(async () => expect((await events(deps)).filter((e) => e.type === "hint_used")).toHaveLength(1));
  });

  it("falls back to the pack's hint when no model can answer", async () => {
    setup({ ...numeric, env: { device: "unavailable", online: false } });
    await userEvent.type(await screen.findByLabelText("Your answer"), "13{Enter}");
    await userEvent.click(await screen.findByRole("button", { name: "Hint for my answer" }));
    expect(await screen.findByText(/with the number you are given/)).toBeTruthy();
  });

  it("shows the answer on request, records solution_viewed, and goes on", async () => {
    const { deps } = setup(numeric);
    await userEvent.type(await screen.findByLabelText("Your answer"), "13{Enter}");
    await userEvent.click(await screen.findByRole("button", { name: "Show the answer" }));
    expect(await screen.findByText(/The answer is/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Added to your cards" })).toBeTruthy();
    await waitFor(async () => expect((await events(deps)).map((e) => e.type)).toEqual(["answered", "solution_viewed"]));
    await userEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(await screen.findByText("Set done")).toBeTruthy();
    expect(screen.getByText("0 of 1 right first time.")).toBeTruthy();
  });
});

describe("Practice: written answers", () => {
  const written = { only: ["q-both-show"], setId: "variables-both-sides" };
  const answer = "Subtract 2x: 4x - 3 = 9. Add 3: 4x = 12. So x = 3.";

  async function submit(text = answer) {
    await userEvent.type(await screen.findByLabelText("Your answer"), text);
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
  }

  it("says where it will run, checks on the device, and shows a rubric with reasons, the badge and the score", async () => {
    const { adapter, deps } = setup({ ...written, reply: () => gradeJson([1, 1, 1], 0.9, "Every step is there.") });
    await screen.findByLabelText("Your answer");
    expect(screen.getByText("Runs on this device")).toBeTruthy();
    await submit();

    expect(await screen.findByRole("heading", { level: 3, name: /3\s*out of 3/ })).toBeTruthy();
    expect(screen.getByText("Every step is there.")).toBeTruthy();
    expect(screen.getAllByText("Met.")).toHaveLength(3);
    expect(screen.getByText("Reason for solution.")).toBeTruthy();
    expect(await screen.findByRole("button", { name: /On this device/ })).toBeTruthy();
    expect(screen.queryByText(/not sure about this grade/)).toBeNull();

    expect(adapter.calls).toHaveLength(1);
    expect(adapter.calls[0]!.mode).toBe("PREFER_ON_DEVICE");
    expect(adapter.calls[0]!.schema).toBeDefined();
    await waitFor(async () => expect(await events(deps)).toEqual([{ type: "answered", questionId: "q-both-show", outcome: "correct", confidence: 0.9 }]));
  });

  it("names the first thing wrong and adds the missed point to the cards", async () => {
    setup({ ...written, reply: () => gradeJson([1, 0, 0], 0.85, "The numbers were not collected on one side.") });
    await submit("4x - 3 = 9");
    expect(await screen.findByText("The numbers were not collected on one side.")).toBeTruthy();
    expect(screen.getAllByText("Missed.")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "Added the missed point to your cards." })).toBeTruthy();
  });

  it("is not sure at low confidence, and Check with the cloud re-grades and replaces the grade with a Cloud badge", async () => {
    const { adapter, deps } = setup({
      ...written,
      reply: (request) => (request.mode === "ONLY_IN_CLOUD" ? gradeJson([1, 1, 1], 0.95, "Cloud: complete.") : gradeJson([1, 0, 0], 0.4, "Device: unclear.")),
    });
    await submit();
    expect(await screen.findByText(/We're not sure about this grade\./)).toBeTruthy();
    expect(screen.getByText("Device: unclear.")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Check with the cloud" }));
    expect(await screen.findByText("Cloud: complete.")).toBeTruthy();
    expect(screen.queryByText("Device: unclear.")).toBeNull();
    expect(await screen.findByRole("button", { name: /^Cloud/ })).toBeTruthy();
    expect(screen.getAllByText(/Checked in the cloud/).length).toBeGreaterThan(0);
    expect(adapter.calls.map((c) => c.mode)).toEqual(["PREFER_ON_DEVICE", "ONLY_IN_CLOUD"]);

    // One answer is one attempt: the cloud's grade is written in place of the device's, which was never logged.
    await waitFor(async () => expect((await events(deps)).map((e) => `${e.outcome}:${e.confidence}`)).toEqual(["correct:0.95"]));
  });

  it("writes a low-confidence grade once, when the learner moves on, if the cloud check never ran", async () => {
    const { deps } = setup({ ...written, env: { device: "ready", online: false }, reply: () => gradeJson([1, 0, 0], 0.3) });
    await submit();
    await screen.findByText(/not sure about this grade/);
    expect(await events(deps)).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Finish" }));
    await waitFor(async () => expect((await events(deps)).map((e) => `${e.outcome}:${e.confidence}`)).toEqual(["partial:0.3"]));
  });

  it("lets the learner skip a written question that cannot be graded now, and finish the set", async () => {
    const { deps } = setup({ ...written, env: { device: "unavailable", online: false } });
    await submit();
    await userEvent.click(await screen.findByRole("button", { name: "Finish for now" }));
    expect(await screen.findByText("Set done")).toBeTruthy();
    expect(screen.getByText("0 of 1 right first time.")).toBeTruthy();
    // Trying again and failing again writes the ungraded attempt only once.
    expect((await events(deps)).filter((e) => e.type === "answered")).toHaveLength(1);
  });

  it("does not offer the cloud check offline, and says it needs a connection", async () => {
    setup({ ...written, env: { device: "ready", online: false }, reply: () => gradeJson([1, 0, 0], 0.3) });
    await submit();
    expect(await screen.findByText(/not sure about this grade/)).toBeTruthy();
    expect(screen.getByText(/The cloud check needs a connection/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Check with the cloud" })).toBeNull();
  });

  it("grades in the cloud with no local model, saying so first, with the Cloud badge", async () => {
    const { adapter } = setup({ ...written, env: { device: "unavailable" }, reply: () => gradeJson([1, 1, 1], 0.9) });
    await screen.findByLabelText("Your answer");
    expect(screen.getByText("Uses the cloud")).toBeTruthy();
    await submit();
    expect(await screen.findByRole("button", { name: /^Cloud/ })).toBeTruthy();
    expect(adapter.calls[0]!.mode).toBe("ONLY_IN_CLOUD");
  });

  it("keeps the answer when nothing can grade it, with no queue and no grade", async () => {
    const { adapter, deps } = setup({ ...written, env: { device: "unavailable", online: false } });
    await screen.findByLabelText("Your answer");
    expect(screen.getByText(/Needs a connection or an on-device model/)).toBeTruthy();
    await submit();
    expect(await screen.findByText(/You're offline and this device can't grade written answers yet\./)).toBeTruthy();
    expect(adapter.calls).toHaveLength(0);
    await waitFor(async () => expect(await events(deps)).toEqual([{ type: "answered", questionId: "q-both-show", outcome: "none", confidence: undefined }]));
  });

  it("says it could not grade this one after one repair try, and shows no raw output", async () => {
    const { adapter } = setup({ ...written, reply: () => "{not json at all" });
    await submit();
    expect(await screen.findByText("Couldn't grade this one. Try again.")).toBeTruthy();
    // Two tries, then (online) one in the cloud, by the handoff policy.
    expect(adapter.calls).toHaveLength(3);
    expect(screen.queryByText(/not json/)).toBeNull();
  });

  it("repairs a grade that does not fit the rubric before showing anything", async () => {
    const { adapter } = setup({
      ...written,
      reply: (_request, call) => (call === 0 ? JSON.stringify({ criteria: [{ id: "made-up", marks: 9, reason: "r" }], feedback: "f", confidence: 1 }) : gradeJson([1, 1, 0], 0.8)),
    });
    await submit();
    expect(await screen.findByRole("heading", { level: 3, name: /2\s*out of 3/ })).toBeTruthy();
    expect(adapter.calls).toHaveLength(2);
  });

  it("asks for an answer first when the box is empty", async () => {
    const { adapter } = setup(written);
    await userEvent.click(await screen.findByRole("button", { name: "Check" }));
    expect(screen.getByRole("alert").textContent).toBe("Write an answer first.");
    expect(adapter.calls).toHaveLength(0);
  });
});
