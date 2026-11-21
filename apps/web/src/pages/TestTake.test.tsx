// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { PackSchema } from "@learning-os/schema";
import { createKernel, type Kernel } from "@learning-os/kernel";
import { createFakeAdapter, testEnv } from "../../../../packages/kernel/src/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sample from "@/packs/samples/sample-math-8.json";
import { MemoryExamStore, setExamStore, type StoredTest } from "@/exam/local";
import { TooltipProvider } from "@/components/ui/tooltip";
import { WorkspaceContext, type WorkspaceState } from "@/shell/WorkspaceContext";
import { buildDock } from "@/shell/nav";

const world = vi.hoisted(() => ({ kernel: null as Kernel | null, online: true, test: null as unknown, pack: null as unknown }));
vi.mock("@/ai/runtime", () => ({ getKernel: () => world.kernel, useRuntime: () => ({ device: "ready", online: world.online }) }));
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => ({ user: { uid: "lena" } }) }));
// No Firebase in this test: sending always fails, which is what offline looks like.
vi.mock("@/firebase", () => ({ getServices: () => null }));
vi.mock("@/exam/useTest", () => ({ useTest: () => ({ status: "ready", test: world.test, pack: world.pack }) }));

const { TestTake } = await import("./TestTake");

const pack = PackSchema.parse(sample);
const workspace = { id: "g", name: "Bright Path", type: "group", role: "learner" } as unknown as WorkspaceState["workspace"];
const state: WorkspaceState = { workspace, workspaces: [workspace], kind: "learner", dock: buildDock("learner"), admin: false, personalId: "p_me" };
const QUESTIONS = ["q-both-mcq", "q-both-numeric", "q-both-show"];

const gradeJson = JSON.stringify({
  criteria: ["collect-x", "collect-numbers", "solution"].map((id, i) => ({ id, marks: i === 2 ? 0 : 1, reason: `Reason for ${id}.` })),
  feedback: "You did not state x.",
  confidence: 0.9,
});

function stored(over: Partial<StoredTest> = {}): StoredTest {
  const now = Date.now();
  return { key: "g~t1", id: "t1", workspaceId: "g", title: "Chapter 4 test", packId: pack.id, version: 1, batchIds: ["b1"], questionIds: QUESTIONS, opensAt: now - 3_600_000, closesAt: now + 3_600_000, durationMinutes: 40, showResults: true, createdBy: "tessa", createdAt: 1, savedAt: 1, ...over };
}

function setup(options: { localModel: boolean; test?: Partial<StoredTest> }) {
  const env = testEnv({ device: options.localModel ? "ready" : "unavailable" });
  const adapter = createFakeAdapter((request) => ({ text: gradeJson, source: request.mode === "ONLY_IN_CLOUD" ? "cloud" : "device" }));
  world.kernel = options.localModel ? createKernel({ adapter, env: () => env, limits: { buckets: false, retry: false } }) : null;
  world.test = stored(options.test);
  world.pack = pack;
  const store = new MemoryExamStore();
  setExamStore(store);
  render(
    <TooltipProvider>
      <WorkspaceContext value={state}>
        <MemoryRouter initialEntries={["/w/g/tests/t1/take"]}>
          <Routes>
            <Route path="/w/g/tests/:testId/take" element={<TestTake />} />
            <Route path="/w/g/today" element={<p>Today</p>} />
          </Routes>
        </MemoryRouter>
      </WorkspaceContext>
    </TooltipProvider>,
  );
  return { adapter, store };
}

beforeEach(() => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false, onchange: null })) as never;
});
afterEach(() => {
  cleanup();
  setExamStore(null);
  world.kernel = null;
  world.online = true;
});

async function answerAll() {
  await userEvent.click(await screen.findByRole("button", { name: "Start test" }));
  await userEvent.click(await screen.findByRole("radio", { name: /B\. .*x = 3/ }));
  await userEvent.click(screen.getByRole("button", { name: "Next" }));
  await userEvent.type(await screen.findByLabelText("Your answer"), "3");
  await userEvent.click(screen.getByRole("button", { name: "Next" }));
  await userEvent.type(await screen.findByLabelText("Your answer"), "x is 3");
  await userEvent.click(screen.getByRole("button", { name: "Submit test…" }));
  await userEvent.click(await screen.findByRole("button", { name: "Submit test" }));
}

describe("taking a test", () => {
  it("has no dock or workspace chrome, and one h1 per screen", async () => {
    setup({ localModel: true });
    await screen.findByRole("heading", { level: 1, name: "Chapter 4 test" });
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.getByRole("button", { name: "Start test" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Start test" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Question 1 of 3" })).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("timer")).toBeTruthy();
    // The only navigation is the question navigator.
    expect(screen.getAllByRole("navigation").map((n) => n.getAttribute("aria-label"))).toEqual(["Questions"]);
  });

  it("keeps Start off before the window opens", async () => {
    setup({ localModel: true, test: { opensAt: Date.now() + 3_600_000, closesAt: Date.now() + 7_200_000 } });
    const start = await screen.findByRole("button", { name: "Start test" });
    expect((start as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/The Start button turns on at/)).toBeTruthy();
  });

  it("saves every answer on the device as it is given, and a reload picks the attempt up again", async () => {
    const { store } = setup({ localModel: true });
    await userEvent.click(await screen.findByRole("button", { name: "Start test" }));
    await userEvent.click(await screen.findByRole("radio", { name: /B\. .*x = 3/ }));
    await waitFor(async () => expect((await store.getAttempt("g", "t1", "lena"))?.answers).toEqual({ "q-both-mcq": "$x = 3$" }));
    expect(screen.getByText("Saved on this device")).toBeTruthy();
    cleanup();
    // Reopen: the attempt is there, so the learner lands inside the test rather than on Start.
    render(
      <TooltipProvider>
        <WorkspaceContext value={state}>
          <MemoryRouter initialEntries={["/w/g/tests/t1/take"]}>
            <Routes>
              <Route path="/w/g/tests/:testId/take" element={<TestTake />} />
            </Routes>
          </MemoryRouter>
        </WorkspaceContext>
      </TooltipProvider>,
    );
    expect(await screen.findByRole("heading", { level: 1, name: "Question 1 of 3" })).toBeTruthy();
  });

  it("marks written answers on the device only, shows no score, and keeps the submission queued offline", async () => {
    world.online = false;
    const { adapter, store } = setup({ localModel: true });
    await answerAll();
    expect(await screen.findByRole("heading", { level: 1, name: "Submitted" })).toBeTruthy();
    await screen.findByText(/Your answers are saved on this device\. Multiple-choice answers are marked now\. Written answers get a provisional mark here/);
    expect(screen.getByText(/On this device/)).toBeTruthy();
    expect(screen.queryByText(/out of/)).toBeNull();
    // Every call stayed on the device: no test answer reaches the cloud.
    expect(adapter.calls.length).toBeGreaterThan(0);
    expect(adapter.calls.every((c) => c.mode !== "ONLY_IN_CLOUD")).toBe(true);
    const saved = (await store.getAttempt("g", "t1", "lena"))!;
    expect(saved.submittedAt).not.toBeNull();
    expect(saved.synced).toBe(false);
    expect(saved.hadLocalModel).toBe(true);
    expect(Object.keys(saved.deviceGrades)).toEqual(["q-both-show"]);
    expect(saved.deviceGrades["q-both-show"]).toMatchObject({ earned: 2, available: 3, target: "device" });
  });

  it("with no local model, saves the written answer with no provisional mark and says the teacher marks it", async () => {
    world.online = false;
    const { store } = setup({ localModel: false });
    await answerAll();
    await screen.findByText(/Your teacher marks the written ones/);
    expect(screen.queryByText(/On this device/)).toBeNull();
    const saved = (await store.getAttempt("g", "t1", "lena"))!;
    expect(saved.hadLocalModel).toBe(false);
    expect(saved.deviceGrades).toEqual({});
    expect(saved.answers["q-both-show"]).toBe("x is 3");
  });

  it("shows the result only after the window closed and the teacher confirmed the written mark", async () => {
    world.online = false;
    const { store } = setup({ localModel: false, test: { closesAt: Date.now() + 3_600_000 } });
    await answerAll();
    await screen.findByRole("heading", { name: "Submitted" });
    // Window closed, teacher confirmed: the result is shown from the device's copy of the review.
    const attempt = (await store.getAttempt("g", "t1", "lena"))!;
    await store.putAttempt({ ...attempt, review: { "q-both-show": { mark: 2, max: 3, feedback: "Close.", at: 1 } } });
    cleanup();
    world.test = stored({ opensAt: Date.now() - 7_200_000, closesAt: Date.now() - 1000 });
    render(
      <TooltipProvider>
        <WorkspaceContext value={state}>
          <MemoryRouter initialEntries={["/w/g/tests/t1/take"]}>
            <Routes>
              <Route path="/w/g/tests/:testId/take" element={<TestTake />} />
            </Routes>
          </MemoryRouter>
        </WorkspaceContext>
      </TooltipProvider>,
    );
    expect(await screen.findByRole("heading", { name: "Your result" })).toBeTruthy();
    expect(screen.getByLabelText("3 out of 5")).toBeTruthy();
    expect(screen.getByText("Reviewed by your teacher")).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Your answers" })).getByText("Close.")).toBeTruthy();
  });
});
