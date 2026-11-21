// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { PackSchema } from "@learning-os/schema";
import { createKernel, type Env, type Kernel } from "@learning-os/kernel";
import { createFakeAdapter, testEnv } from "../../../../../packages/kernel/src/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sample from "@/packs/samples/sample-math-8.json";
import { TooltipProvider } from "@/components/ui/tooltip";
import { keyPointsOf } from "@/study/teachback";
import { memoryStudyDeps } from "@/study/testing";
import { usePackState } from "@/study/usePackState";

const world = vi.hoisted(() => ({ kernel: null as Kernel | null }));
vi.mock("@/ai/runtime", () => ({
  getKernel: () => world.kernel,
  useRuntime: () => ({ device: "ready", online: true }),
  cancelQueued: vi.fn(async () => undefined),
  onQueuedJobDone: () => () => undefined,
}));

const { TeachBack } = await import("./TeachBack");
const { PackProvider } = await import("./PackLayout");

const pack = PackSchema.parse(sample);
const CONCEPT = "two-step-equations";
const concept = pack.concepts.find((c) => c.id === CONCEPT)!;
const POINTS = keyPointsOf(concept);

beforeEach(() => {
  localStorage.clear();
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false, onchange: null })) as never;
});
afterEach(() => {
  cleanup();
  world.kernel = null;
});

/** One verdict for each of the pack's key points: the first is covered, the rest missed. */
const reply = (confidence = 0.9, covered = 1) =>
  JSON.stringify({
    points: POINTS.map((_p, i) => ({ n: i + 1, status: i < covered ? "covered" : "missed", reason: i < covered ? "Covered." : "You mentioned the idea but not the step that matters." })),
    followUp: "What do you do first, and why?",
    confidence,
  });

function setup(options: { env?: Partial<Env>; reply?: string } = {}) {
  const env = testEnv(options.env);
  const source = env.device === "ready" ? "device" : "cloud";
  const adapter = createFakeAdapter(() => ({ text: options.reply ?? reply(), source }), source);
  world.kernel = createKernel({ adapter, env: () => env, limits: { buckets: false, retry: false } });
  const deps = memoryStudyDeps();

  function Harness() {
    const study = usePackState(pack.id, deps);
    if (study.status !== "ready") return null;
    return (
      <PackProvider
        value={{
          workspaceId: "w",
          stored: { workspaceId: "w", packId: pack.id, version: 1, pack, origin: "sample", savedAt: 0 },
          pack,
          state: study.state,
          record: study.record,
          base: `/w/w/packs/${pack.id}`,
        }}
      >
        <TeachBack />
      </PackProvider>
    );
  }
  render(
    <TooltipProvider>
      <MemoryRouter initialEntries={[`/w/w/packs/${pack.id}/learn/${CONCEPT}/teach-back`]}>
        <Routes>
          <Route path="/w/w/packs/:packId/learn/:conceptId/teach-back" element={<Harness />} />
        </Routes>
      </MemoryRouter>
    </TooltipProvider>,
  );
  return { adapter, deps };
}

async function explain(text = "You undo the adding first, then the multiplying.") {
  await screen.findByRole("heading", { level: 1, name: /Explain Solving two-step equations to a friend/ });
  await userEvent.click(screen.getByRole("radio", { name: "Type" }));
  await userEvent.click(screen.getByRole("button", { name: "Start" }));
  await userEvent.type(screen.getByRole("textbox", { name: "Your explanation" }), text);
  await userEvent.click(screen.getByRole("button", { name: "Check my explanation" }));
}

describe("Teach-back", () => {
  it("offers Type, Write and Speak in that order, and starts with the prompt", async () => {
    setup();
    await screen.findByRole("heading", { level: 1 });
    expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual(["Type", "Write", "Speak"]);
  });

  it("checks on the device, lists every key point with a status word, asks one question and records one answered event", async () => {
    const { adapter, deps } = setup();
    await explain();

    expect(await screen.findByRole("heading", { name: "What you covered" })).toBeTruthy();
    expect(adapter.calls).toHaveLength(1);
    expect(adapter.calls[0]!.mode).not.toBe("ONLY_IN_CLOUD");
    expect(screen.getByRole("button", { name: /On this device/ })).toBeTruthy();
    expect(screen.getAllByText(/^Covered\./)).toHaveLength(1);
    expect(screen.getAllByText(/^Missed\./)).toHaveLength(POINTS.length - 1);
    expect(screen.getByRole("heading", { name: "One question for you" })).toBeTruthy();
    expect(screen.getByText("What do you do first, and why?")).toBeTruthy();

    await waitFor(async () => {
      const events = (await deps.events.readAll(pack.id)).filter((e) => e.type === "answered" && e.conceptId === CONCEPT);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ outcome: "partial", ranOn: "device" });
      expect(events[0]!.questionId).toBeUndefined();
    });
  });

  it("skips the question without changing mastery", async () => {
    const { deps } = setup();
    await explain();
    await screen.findByRole("heading", { name: "One question for you" });
    await userEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(screen.queryByRole("heading", { name: "One question for you" })).toBeNull();
    expect((await deps.events.readAll(pack.id)).filter((e) => e.type === "answered")).toHaveLength(1);
  });

  it("does not show a missed key point's text until it is asked for", async () => {
    setup();
    await explain();
    await screen.findByRole("heading", { name: "What you covered" });
    expect(screen.getAllByText("Show this key point")).toHaveLength(POINTS.length - 1);
    expect((screen.getByText(POINTS[1]!).closest("details") as HTMLDetailsElement).open).toBe(false);
  });

  it("says when every key point is covered, as success, with no question blocked", async () => {
    setup({ reply: reply(0.95, POINTS.length) });
    await explain();
    expect(await screen.findByRole("heading", { name: `You covered all ${POINTS.length} key points` })).toBeTruthy();
  });

  it("offers a check by the cloud when the device was unsure, and records only a changed outcome", async () => {
    const { deps } = setup({ reply: reply(0.3) });
    await explain();
    expect(await screen.findByText(/wasn't sure about this one/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Check with the cloud" })).toBeTruthy();
    expect((await deps.events.readAll(pack.id)).filter((e) => e.type === "answered")).toHaveLength(1);
  });

  it("keeps the explanation and explains when nothing can check it (allowance used up)", async () => {
    setup({ env: { cloudBudgetExhausted: true, device: "unavailable" } });
    await explain("My own words.");
    expect(await screen.findByText(/Teach-back checks are paused/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Back to my explanation" }));
    expect((screen.getByRole("textbox", { name: "Your explanation" }) as HTMLTextAreaElement).value).toBe("My own words.");
  });

  it("keeps the explanation in the device's storage while it is written", async () => {
    setup();
    await explain("Saved as I go.");
    await waitFor(() => expect(Object.values({ ...localStorage }).some((v) => v === "Saved as I go.")).toBe(true));
  });
});
