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

const world = vi.hoisted(() => ({ created: [] as unknown[][] }));
vi.mock("sonner", () => ({ toast: vi.fn() }));
vi.mock("@/workspace/useGroup", () => ({ useGroup: () => ({ db: {}, person: { uid: "t" }, workspace: { id: "g", name: "Bright Path", role: "teacher" }, myBatchIds: [] }) }));
vi.mock("@/workspace/groups", () => ({ listBatches: async () => [{ id: "b1", name: "Batch 8A", createdAt: 1 }] }));
vi.mock("@/exam/tests", () => ({ createTest: async (...args: unknown[]) => (world.created.push(args), "new-id") }));

const { TestBuilder } = await import("./TestBuilder");
const pack = PackSchema.parse(sample);
const workspace = { id: "g", name: "Bright Path", type: "group", role: "teacher" } as unknown as WorkspaceState["workspace"];
const state: WorkspaceState = { workspace, workspaces: [workspace], kind: "teacher", dock: buildDock("teacher"), admin: false, personalId: "p_me" };

beforeEach(async () => {
  world.created = [];
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false, onchange: null })) as never;
  const repo = new MemoryPackRepository();
  await repo.save("g", pack, { version: 1, origin: "cloud" });
  setPackRepository(repo);
});
afterEach(() => {
  cleanup();
  setPackRepository(null);
});

function renderPage() {
  render(
    <WorkspaceContext value={state}>
      <MemoryRouter initialEntries={["/w/g/tests/new"]}>
        <Routes>
          <Route path="/w/g/tests/new" element={<TestBuilder />} />
          <Route path="/w/g/tests" element={<p>Tests list</p>} />
        </Routes>
      </MemoryRouter>
    </WorkspaceContext>,
  );
}

describe("Test builder", () => {
  it("totals the counts, refuses more than the bank holds, and refuses an empty test", async () => {
    renderPage();
    const field = await screen.findByLabelText("Solving one-step equations, Multiple choice count", {}, { timeout: 3000 });
    await userEvent.click(screen.getByRole("button", { name: "Schedule…" }));
    expect(screen.getByText("Add at least one question.")).toBeTruthy();
    expect(screen.getByText("0 questions")).toBeTruthy();

    await userEvent.clear(field);
    await userEvent.type(field, "1");
    await userEvent.type(screen.getByLabelText("Solving one-step equations, Written count"), "1");
    expect(screen.getByText(/^2 questions · about \d+ minutes$/)).toBeTruthy();

    const numeric = screen.getByLabelText("Solving one-step equations, Numeric count");
    await userEvent.clear(numeric);
    await userEvent.type(numeric, "9");
    expect(screen.getByText(/Only 1 in the question bank/)).toBeTruthy();
  });

  it("picks questions by concept and kind from the pack's bank and schedules them for the chosen batches", async () => {
    renderPage();
    await userEvent.type(await screen.findByLabelText("Variables on both sides, Multiple choice count", {}, { timeout: 3000 }), "1");
    await userEvent.type(screen.getByLabelText("Variables on both sides, Written count"), "1");
    await userEvent.click(screen.getByRole("button", { name: "Schedule…" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("checkbox", { name: "Batch 8A" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Schedule for 1 batch" }));
    await waitFor(() => expect(world.created).toHaveLength(1));
    expect(world.created[0]![3]).toMatchObject({ packId: pack.id, version: 1, batchIds: ["b1"], questionIds: ["q-both-mcq", "q-both-show"], showResults: true });
    expect(await screen.findByText("Tests list")).toBeTruthy();
  });

  it("can spread a total across concepts for you", async () => {
    renderPage();
    await screen.findByLabelText("Solving one-step equations, Multiple choice count", {}, { timeout: 3000 });
    const total = screen.getByLabelText("Spread across concepts");
    await userEvent.clear(total);
    await userEvent.type(total, "5");
    await userEvent.click(screen.getByRole("button", { name: "Choose for me" }));
    expect(screen.getByText(/^5 questions · about \d+ minutes$/)).toBeTruthy();
  });
});
