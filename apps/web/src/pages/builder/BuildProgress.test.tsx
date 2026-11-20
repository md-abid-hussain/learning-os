// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import type { BuildReport } from "@learning-os/pack-builder";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BuilderJob } from "@/ai/buildStore";
import { TooltipProvider } from "@/components/ui/tooltip";
import { WorkspaceContext, type WorkspaceState } from "@/shell/WorkspaceContext";
import { buildDock } from "@/shell/nav";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { message: vi.fn() }) }));
const runtime = vi.hoisted(() => ({ device: "unsupported", online: true }));
vi.mock("@/ai/runtime", () => ({ useRuntime: () => runtime }));
const store = vi.hoisted(() => ({ job: undefined as unknown, report: undefined as unknown }));
vi.mock("@/ai/buildStore", () => ({ loadJob: async () => store.job, indexedDbCheckpointStore: { load: async () => undefined } }));
const runner = vi.hoisted(() => ({ snapshot: { id: "lin-1", active: true, report: null as unknown, draftSaved: false, error: null as string | null }, resumeBuild: vi.fn(async () => undefined), cancelBuild: vi.fn(), isRunning: vi.fn(() => true) }));
vi.mock("@/builder/runner", () => ({ useBuild: () => runner.snapshot, resumeBuild: runner.resumeBuild, cancelBuild: runner.cancelBuild, isRunning: runner.isRunning }));

const { BuildProgress } = await import("./BuildProgress");

const workspace = { id: "g_team", name: "Bright Path", type: "group", role: "teacher" } as unknown as WorkspaceState["workspace"];
const state: WorkspaceState = { workspace, workspaces: [workspace], kind: "teacher", dock: buildDock("teacher"), admin: false, personalId: "p_me" };
const job: BuilderJob = { id: "lin-1", workspaceId: "g_team", kind: "build", title: "Linear equations", profileId: "x", level: "Grade 8", language: "English", tier: "standard", steps: { diagrams: false, verify: true }, createdAt: 1, updatedAt: 1 };

const report = (over: Partial<BuildReport>): BuildReport =>
  ({
    buildId: "lin-1",
    title: "Linear equations",
    status: "running",
    tier: "standard",
    models: [],
    steps: [
      { id: "ingest", status: "done", detail: "1 sources" },
      { id: "outline", status: "done", detail: "3 concepts found" },
      { id: "sections", status: "running" },
      { id: "diagrams", status: "pending" },
      { id: "verify", status: "pending" },
      { id: "assemble", status: "pending" },
    ],
    sections: [
      { conceptId: "a", title: "One-step equations", status: "done", attempts: 1, questions: 4 },
      { conceptId: "b", title: "Two-step equations", status: "pending", attempts: 0, questions: 0 },
      { conceptId: "c", title: "Both sides", status: "pending", attempts: 0, questions: 0 },
    ],
    flags: [],
    tokens: { inTokens: 0, outTokens: 0, calls: 0, estimatedCalls: 0 },
    elapsedMs: 0,
    counts: { concepts: 3, questions: 9, workedExamples: 0, diagrams: 0 },
    ...over,
  }) as BuildReport;

function renderPage() {
  return render(
    <TooltipProvider>
      <WorkspaceContext value={state}>
        <MemoryRouter initialEntries={["/w/g_team/builder/lin-1/build"]}>
          <Routes>
            <Route path="/w/:wid/builder/:packId/build" element={<BuildProgress />} />
          </Routes>
        </MemoryRouter>
      </WorkspaceContext>
    </TooltipProvider>,
  );
}

beforeEach(() => {
  store.job = job;
  runtime.online = true;
  runner.snapshot = { id: "lin-1", active: true, report: report({}), draftSaved: false, error: null };
  runner.isRunning.mockReturnValue(true);
  runner.resumeBuild.mockClear();
  runner.cancelBuild.mockClear();
});
afterEach(cleanup);

describe("Build progress", () => {
  it("shows the steps the teacher chose, with the running section named, and what is ready so far", async () => {
    renderPage();
    expect(await screen.findByText("Section 2 of 3 · Two-step equations")).toBeTruthy();
    expect(screen.getByText("Writing questions")).toBeTruthy();
    expect(screen.getByText("Checking answers")).toBeTruthy();
    expect(screen.queryByText("Drawing diagrams")).toBeNull(); // diagrams were switched off
    expect(screen.getByText("1 of 3 concepts")).toBeTruthy();
    expect(screen.getByText("4 questions")).toBeTruthy();
    expect(screen.getByText("You can keep working. If you close this tab, we'll pick up where we left off.")).toBeTruthy();
  });

  it("says a section failed and retries only that section", async () => {
    const user = userEvent.setup();
    runner.snapshot = {
      ...runner.snapshot,
      active: false,
      report: report({ status: "failed", sections: [{ conceptId: "b", title: "Two-step equations", status: "failed", attempts: 5, questions: 0 }] as BuildReport["sections"] }),
    };
    runner.isRunning.mockReturnValue(false);
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Try this section again" }));
    expect(runner.resumeBuild).toHaveBeenCalledWith(job, ["b"]);
  });

  it("offers Review pack when the build is done, with counts from the draft", async () => {
    runner.snapshot = { ...runner.snapshot, active: false, draftSaved: true, report: report({ status: "complete-with-flags", flags: [{ code: "answer-key-mismatch", severity: "error", step: "verify", message: "x" }] }) };
    runner.isRunning.mockReturnValue(false);
    renderPage();
    expect(await screen.findByText("Your pack is ready to review")).toBeTruthy();
    expect(screen.getByText(/3 concepts · 9 questions · 0 diagrams\. 1 item needs your review before publishing\./)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Review pack" })).toBeTruthy();
  });

  it("explains a pause offline and does not resume until the connection is back", async () => {
    runtime.online = false;
    runner.snapshot = { ...runner.snapshot, active: false, report: report({ status: "paused", pauseReason: "offline" }) };
    runner.isRunning.mockReturnValue(false);
    renderPage();
    expect(await screen.findByText("Paused while you're offline")).toBeTruthy();
    expect(runner.resumeBuild).not.toHaveBeenCalled();
  });

  it("picks up a build interrupted by a reload, once", async () => {
    runner.snapshot = { ...runner.snapshot, active: false };
    runner.isRunning.mockReturnValue(false);
    renderPage();
    await waitFor(() => expect(runner.resumeBuild).toHaveBeenCalledTimes(1));
  });

  it("asks before cancelling, with Keep building focused", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Cancel build" }));
    expect(await screen.findByText("Cancel this build?")).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Keep building"));
    await user.click(screen.getAllByRole("button", { name: "Cancel build" }).at(-1)!);
    expect(runner.cancelBuild).toHaveBeenCalledWith("lin-1");
  });

  it("says plainly when the build is not on this device", async () => {
    store.job = undefined;
    runner.snapshot = { ...runner.snapshot, report: null };
    renderPage();
    expect(await screen.findByText("We can't find this build")).toBeTruthy();
  });
});
