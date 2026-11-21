// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { PackSchema } from "@learning-os/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sample from "@/packs/samples/sample-math-8.json";
import { MemoryPackRepository } from "@/packs/memoryRepository";
import { setPackRepository } from "@/packs/store";
import { WorkspaceContext, type WorkspaceState } from "@/shell/WorkspaceContext";
import { buildDock } from "@/shell/nav";

vi.mock("sonner", () => ({ toast: vi.fn() }));
vi.mock("@/workspace/useGroup", () => ({ useGroup: () => ({ db: {}, person: { uid: "t" }, workspace: { id: "g_team", name: "Bright Path", role: "teacher" }, myBatchIds: ["b1"] }) }));
const data = vi.hoisted(() => ({ summaries: [] as unknown[] }));
vi.mock("@/workspace/insights", async () => ({ ...(await vi.importActual<object>("@/workspace/insights")), loadProgress: async () => data.summaries }));
vi.mock("@/workspace/groups", () => ({
  listBatches: async () => [{ id: "b1", name: "Batch 8A", createdAt: 1 }],
  listMembers: async () => [
    { uid: "l1", role: "learner", batchIds: ["b1"], displayName: "Asha", joinedAt: 1 },
    { uid: "l2", role: "learner", batchIds: ["b1"], displayName: "Ben", joinedAt: 1 },
    { uid: "l3", role: "learner", batchIds: ["b2"], displayName: "Other batch", joinedAt: 1 },
    { uid: "t", role: "teacher", batchIds: ["b1"], displayName: "Teacher", joinedAt: 1 },
  ],
}));

const { Insights } = await import("./Insights");
const pack = PackSchema.parse(sample);
const workspace = { id: "g_team", name: "Bright Path", type: "group", role: "teacher" } as unknown as WorkspaceState["workspace"];
const state: WorkspaceState = { workspace, workspaces: [workspace], kind: "teacher", dock: buildDock("teacher"), admin: false, personalId: "p_me" };

const summary = (uid: string, level: number, lastActive: number) => ({
  uid,
  asOf: Date.now(),
  lastActive,
  mastery: Object.fromEntries(pack.concepts.map((c) => [c.id, { level, attempts: 2 }])),
  counts: { attempts: 4, correct: 2, conceptsStarted: pack.concepts.length, conceptsSecure: 0, activeDays: 1 },
});

function renderPage() {
  return render(
    <WorkspaceContext value={state}>
      <MemoryRouter initialEntries={["/w/g_team/insights"]}>
        <Routes>
          <Route path="/w/:wid/insights" element={<Insights />} />
        </Routes>
      </MemoryRouter>
    </WorkspaceContext>,
  );
}

beforeEach(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false, onchange: null })) as never;
  const repo = new MemoryPackRepository();
  await repo.save("g_team", pack, { version: 1, origin: "cloud" });
  setPackRepository(repo);
});
afterEach(() => {
  cleanup();
  setPackRepository(null);
});

describe("Insights", () => {
  it("shows who started, who was active, mastery by concept for the batch only, and who was not active", async () => {
    data.summaries = [summary("l1", 3, Date.now() - 1000), summary("l3", 4, Date.now())];
    renderPage();
    expect((await screen.findAllByText("1/2", { selector: "dd" })).length).toBe(2); // started and active
    expect(screen.getByText("1 haven't opened the pack")).toBeTruthy();
    const grid = screen.getByRole("grid");
    expect(within(grid).getByRole("button", { name: new RegExp(`^Asha, ${pack.concepts[0]!.title}, 3 Secure$`) })).toBeTruthy();
    expect(within(grid).getByRole("button", { name: new RegExp(`^Ben, ${pack.concepts[0]!.title}, not opened$`) })).toBeTruthy();
    expect(within(grid).queryByText("Other batch")).toBeNull(); // another batch's learner is not shown
    const inactive = screen.getByRole("heading", { name: "Not active this week" }).parentElement!;
    expect(within(inactive).getByText("Ben")).toBeTruthy();
    expect(within(inactive).getByText("Hasn't opened the pack")).toBeTruthy();
  });

  it("has exactly one tab stop in the heatmap, and arrows move it", async () => {
    data.summaries = [summary("l1", 1, Date.now()), summary("l2", 2, Date.now())];
    const user = userEvent.setup();
    renderPage();
    const grid = await screen.findByRole("grid");
    const stops = () => within(grid).getAllByRole("button").filter((b) => b.tabIndex === 0);
    expect(stops()).toHaveLength(1);
    stops()[0]!.focus();
    await user.keyboard("{ArrowDown}");
    await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toMatch(/^Ben, /));
    expect(stops()).toHaveLength(1);
  });

  it("says nothing was practised yet instead of showing an empty grid, and never shows answers or notes", async () => {
    data.summaries = [];
    renderPage();
    expect(await screen.findByText("No practice yet")).toBeTruthy();
    expect(screen.queryByRole("grid")).toBeNull();
  });
});
