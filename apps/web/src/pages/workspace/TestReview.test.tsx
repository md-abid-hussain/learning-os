// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { PackSchema } from "@learning-os/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sample from "@/packs/samples/sample-math-8.json";

const world = vi.hoisted(() => ({ submissions: [] as unknown[], confirmed: [] as unknown[][] }));
const pack = PackSchema.parse(sample);
vi.mock("@/workspace/useGroup", () => ({ useGroup: () => ({ db: {}, person: { uid: "t" }, workspace: { id: "g", name: "Bright Path", role: "teacher" }, myBatchIds: [] }) }));
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => ({ user: { uid: "t" } }) }));
// A stable value, as the real hook returns: a new object every render would restart the queue forever.
const loaded = { status: "ready", test: { id: "t1", title: "Chapter 4 test", questionIds: ["q-both-mcq", "q-both-show", "q-word-ages"] }, pack };
vi.mock("@/exam/useTest", () => ({ useTest: () => loaded }));
vi.mock("@/exam/tests", () => ({
  listSubmissions: async () => world.submissions,
  confirmMark: async (...args: unknown[]) => void world.confirmed.push(args),
}));
vi.mock("@/workspace/groups", () => ({ listMembers: async () => [{ uid: "l1", role: "learner", batchIds: ["b1"], displayName: "Meera Rao", joinedAt: 1 }, { uid: "l2", role: "learner", batchIds: ["b1"], displayName: "Ben Cho", joinedAt: 1 }] }));

const { TestReview } = await import("./TestReview");

const sub = (uid: string, over: Record<string, unknown> = {}) => ({ uid, answers: { "q-both-mcq": "$x = 3$", "q-both-show": "x is 3", "q-word-ages": "" }, deviceGrades: {}, flags: [], startedAt: 1, deviceSubmittedAt: 2, submittedAt: 3, review: {}, reviewedAt: null, ...over });

beforeEach(() => {
  world.confirmed = [];
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false, onchange: null })) as never;
});
afterEach(cleanup);

function renderPage() {
  render(
    <MemoryRouter initialEntries={["/w/g/tests/t1/review"]}>
      <Routes>
        <Route path="/w/g/tests/:testId/review" element={<TestReview />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("Marks to confirm", () => {
  it("lists written answers that count, never multiple-choice or empty ones, and shows the device's suggestion", async () => {
    world.submissions = [sub("l1", { deviceGrades: { "q-both-show": { earned: 2, available: 3, confidence: 0.9, feedback: "Missing x.", criteria: [], target: "device" } } }), sub("l2")];
    renderPage();
    const list = await screen.findByRole("list", { name: "Answers to confirm" });
    expect(list.querySelectorAll("li")).toHaveLength(2);
    expect(list.textContent).toContain("Meera Rao");
    expect(list.textContent).toContain("Q2 · 3 marks");
    expect(screen.getByText("2 of 3")).toBeTruthy();
    expect(screen.getByText(/Provisional mark from the learner's device/)).toBeTruthy();
  });

  it("says so when the learner's device had no local model", async () => {
    world.submissions = [sub("l2")];
    renderPage();
    expect(await screen.findByText(/No provisional mark\. This learner's device couldn't mark written answers/)).toBeTruthy();
    expect(screen.queryByText("Suggested grade")).toBeNull();
  });

  it("needs a mark picked, then confirms it with the feedback, moves to the next and ends on All marks confirmed", async () => {
    world.submissions = [sub("l1"), sub("l2")];
    renderPage();
    await screen.findByRole("list", { name: "Answers to confirm" });
    await userEvent.click(screen.getByRole("button", { name: "Save and next" }));
    expect(screen.getByRole("alert").textContent).toBe("Pick a mark first.");
    expect(world.confirmed).toHaveLength(0);

    await userEvent.keyboard("2");
    expect((screen.getByRole("radio", { name: "2" }) as HTMLElement).getAttribute("aria-checked")).toBe("true");
    await userEvent.type(screen.getByLabelText(/Feedback to Meera/), "Good start.");
    await userEvent.click(screen.getByRole("button", { name: "Save and next" }));
    await waitFor(() => expect(world.confirmed).toHaveLength(1));
    expect(world.confirmed[0]!.slice(2, 5)).toEqual(["t1", "l1", "q-both-show"]);
    expect(world.confirmed[0]![5]).toMatchObject({ mark: 2, max: 3, feedback: "Good start." });
    expect(await screen.findByText("Ben Cho")).toBeTruthy();
    expect(screen.getByLabelText(/Feedback to Ben/)).toBeTruthy();

    await userEvent.keyboard("0");
    await userEvent.click(screen.getByRole("button", { name: "Save and next" }));
    expect(await screen.findByRole("heading", { name: "All marks confirmed" })).toBeTruthy();
  });

  it("skips answers already confirmed, and shows Nothing to confirm when none are left", async () => {
    world.submissions = [sub("l1", { review: { "q-both-show": { mark: 1, max: 3, at: 1 } } })];
    renderPage();
    expect(await screen.findByRole("heading", { name: "Nothing to confirm" })).toBeTruthy();
  });
});
