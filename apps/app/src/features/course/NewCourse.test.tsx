import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/data/db";
import { MotionProvider } from "@/lib/motion";
import { ThemeProvider } from "@/lib/theme";

const enqueue = vi.fn(async (j: unknown) => j);
vi.mock("@/jobs/runtime", () => ({ getJobs: () => ({ enqueue }) }));
vi.mock("@/kernel/runtime", () => ({
  trackedKernel: () => ({}),
  getRuntimeState: () => ({ device: "ready" }),
  useRuntime: () => ({ online: true, device: "ready", downloadProgress: 0, deviceSpeed: "fast", firstWordMs: 1000, routePref: "auto", inflight: [], queued: 0, traces: [] }),
  DAILY_CLOUD_ALLOWANCE: 200,
}));
vi.mock("@/kernel/shareMeter", () => ({ cloudRunsToday: () => 10, useMeter: () => ({ total: 0, device: 0, cloud: 0 }) }));
vi.mock("@/visuals/blocks/FlowView", () => ({ default: ({ block }: { block: { nodes: unknown[] } }) => <div data-testid="roadmap">{block.nodes.length} nodes</div> }));
vi.mock("@learning-os/kernel", async (orig) => ({
  ...(await orig<typeof import("@learning-os/kernel")>()),
  runStructured: vi.fn(async () => ({
    status: "done",
    repaired: false,
    usage: { inTokens: 1, outTokens: 1, calls: 1 },
    runs: [{ trace: { target: "device", reason: "local-model-ready", kind: "syllabus.parse", firstChunkMs: 900, latencyMs: 1200, inTokensEst: 1, outTokensEst: 1 } }],
    value: {
      term: "Autumn 2026",
      courses: [
        { title: "Operating Systems", units: [{ title: "Processes", topics: ["PCB"], dependsOn: [] }, { title: "Scheduling", topics: [], dependsOn: ["Processes"] }], exams: [] },
        { title: "Databases", units: [{ title: "SQL", topics: [], dependsOn: [] }], exams: [] },
      ],
    },
  })),
}));

import { NewCourse } from "./NewCourse";

const renderIt = () =>
  render(
    <ThemeProvider>
      <MotionProvider initial="off">
        <MemoryRouter initialEntries={["/course/new"]}>
          <Routes>
            <Route path="/course/new" element={<NewCourse />} />
            <Route path="/library" element={<div>library</div>} />
            <Route path="/course/:id" element={<div>course page</div>} />
          </Routes>
        </MemoryRouter>
      </MotionProvider>
    </ThemeProvider>,
  );

beforeEach(async () => {
  enqueue.mockClear();
  await Promise.all([db.courses.clear(), db.kv.clear()]);
});

describe("syllabus to course", () => {
  it("reads the text, shows an editable outline with a roadmap, and does nothing until the last button", async () => {
    renderIt();
    await userEvent.type(screen.getByRole("textbox"), "Operating Systems weeks 1-4 processes scheduling\nDatabases SQL");
    await userEvent.click(screen.getByRole("button", { name: "Read it" }));
    await screen.findByText(/Found 2 courses and 3 units/);
    expect(await screen.findAllByTestId("roadmap")).toHaveLength(2);
    expect(screen.getAllByText("No exam date found")).toHaveLength(2);
    expect(await db.courses.count()).toBe(0);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("lets the learner rename, remove and reorder before anything is saved", async () => {
    renderIt();
    await userEvent.type(screen.getByRole("textbox"), "Operating Systems weeks 1-4 processes scheduling\nDatabases SQL");
    await userEvent.click(screen.getByRole("button", { name: "Read it" }));
    await screen.findByText(/Found 2 courses/);
    const os = screen.getByRole("region", { name: "Operating Systems" });
    await userEvent.clear(within(os).getByLabelText("Unit 1 title"));
    await userEvent.type(within(os).getByLabelText("Unit 1 title"), "Processes and threads");
    await userEvent.click(within(os).getByRole("button", { name: "Move Scheduling up" }));
    expect((within(os).getByLabelText("Unit 1 title") as HTMLInputElement).value).toBe("Scheduling");
    await userEvent.click(within(os).getByRole("button", { name: "Remove course" }));
    expect(screen.queryByRole("region", { name: "Operating Systems" })).toBeNull();
    expect(await db.courses.count()).toBe(0);
  });

  it("saves the courses and queues one build job per unit when asked to build now", async () => {
    renderIt();
    await userEvent.type(screen.getByRole("textbox"), "Operating Systems weeks 1-4 processes scheduling\nDatabases SQL");
    await userEvent.click(screen.getByRole("button", { name: "Read it" }));
    await screen.findByText(/Found 2 courses/);
    await userEvent.click(screen.getByRole("button", { name: "Looks right" }));
    expect(screen.getByText(/You have 190 left today/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Add and build" }));
    await waitFor(() => expect(enqueue).toHaveBeenCalledTimes(3));
    expect((await db.courses.toArray()).map((c) => c.id).sort()).toEqual(["c-databases", "c-operating-systems"]);
    expect(enqueue.mock.calls.map((c) => (c[0] as { kind: string }).kind)).toEqual(["unit.build", "unit.build", "unit.build"]);
  });

  it("adds the courses without queueing builds when the learner wants to build unit by unit", async () => {
    renderIt();
    await userEvent.type(screen.getByRole("textbox"), "Operating Systems weeks 1-4 processes scheduling\nDatabases SQL");
    await userEvent.click(screen.getByRole("button", { name: "Read it" }));
    await screen.findByText(/Found 2 courses/);
    await userEvent.click(screen.getByRole("button", { name: "Looks right" }));
    await userEvent.click(screen.getByRole("radio", { name: /Add the courses only/ }));
    await userEvent.click(screen.getByRole("button", { name: "Add courses" }));
    await waitFor(async () => expect(await db.courses.count()).toBe(2));
    expect(enqueue).not.toHaveBeenCalled();
  });
});

describe("when the cloud does not answer", () => {
  it("shows the shared unreachable state with Retry, keeps the text, and never the raw error", async () => {
    const kernel = await import("@learning-os/kernel");
    vi.mocked(kernel.runStructured).mockRejectedValueOnce(new Error("FirebaseError: AI/api-not-enabled 403 permission denied https://firebasevertexai.googleapis.com/x"));
    renderIt();
    await userEvent.type(screen.getByRole("textbox"), "Operating Systems weeks 1-4 processes scheduling");
    await userEvent.click(screen.getByRole("button", { name: "Read it" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("The cloud isn't reachable right now.");
    expect(alert.textContent).not.toMatch(/403|permission|firebase/i);
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toContain("Operating Systems");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByText(/Found 2 courses/);
  });
});
