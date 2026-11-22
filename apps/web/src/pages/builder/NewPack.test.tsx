// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listJobs, loadSources } from "@/ai/buildStore";
import { TooltipProvider } from "@/components/ui/tooltip";
import { WorkspaceContext, type WorkspaceState } from "@/shell/WorkspaceContext";
import { buildDock } from "@/shell/nav";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { message: vi.fn() }) }));
const runtime = vi.hoisted(() => ({ device: "unsupported", online: true }));
vi.mock("@/ai/runtime", () => ({ getKernel: () => null, useRuntime: () => runtime }));
const startBuild = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@/builder/runner", () => ({ startBuild, saveDraftPack: vi.fn() }));

const { NewPack } = await import("./NewPack");

const workspace = { id: "g_team", name: "Bright Path", type: "group", role: "teacher" } as unknown as WorkspaceState["workspace"];
const state: WorkspaceState = { workspace, workspaces: [workspace], kind: "teacher", dock: buildDock("teacher"), admin: false, personalId: "p_me" };

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}
function renderPage() {
  return render(
    <TooltipProvider>
      <WorkspaceContext value={state}>
        <MemoryRouter initialEntries={["/w/g_team/builder/new"]}>
          <Routes>
            <Route path="/w/:wid/builder/new" element={<NewPack />} />
            <Route path="*" element={<Where />} />
          </Routes>
        </MemoryRouter>
      </WorkspaceContext>
    </TooltipProvider>,
  );
}

beforeEach(() => {
  runtime.device = "unsupported";
  runtime.online = true;
  startBuild.mockClear();
});
afterEach(cleanup);

describe("New pack", () => {
  it("keeps Build pack disabled until there is a title and a source", async () => {
    const user = userEvent.setup();
    renderPage();
    expect(screen.getByText("Add at least one source to build.")).toBeTruthy();
    const build = screen.getByRole("button", { name: "Build pack" });
    expect(build).toHaveProperty("disabled", true);
    await user.type(screen.getByLabelText("Pack title"), "Linear equations");
    expect(build).toHaveProperty("disabled", true);
    await user.click(screen.getByRole("button", { name: "Paste text" }));
    await user.type(screen.getByLabelText("Pasted text"), "A two-step equation has two operations.");
    expect(build).toHaveProperty("disabled", false);
  });

  it("builds in the cloud when there is no on-device model, says why, and goes to the progress screen", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByLabelText("Pack title"), "Ratios");
    await user.click(screen.getByRole("button", { name: "Paste text" }));
    fireEvent.change(screen.getByLabelText("Pasted text"), { target: { value: "Ratios compare two quantities. ".repeat(20) } });
    expect(screen.getByText("This will be built in the cloud")).toBeTruthy();
    expect(screen.getByText(/no on-device model ready/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Build pack" }));
    await waitFor(() => expect(startBuild).toHaveBeenCalledTimes(1));
    const [job, sources] = startBuild.mock.calls[0] as unknown as [{ workspaceId: string; title: string; steps: object }, { kind: string }[]];
    expect(job).toMatchObject({ workspaceId: "g_team", title: "Ratios", steps: { diagrams: true, verify: true } });
    expect(sources.map((s) => s.kind)).toEqual(["text"]);
    await waitFor(() => expect(screen.getByTestId("where").textContent).toMatch(/^\/w\/g_team\/builder\/ratios-[a-z0-9]{4}\/build$/));
  });

  it("offers 'Build when online' offline, and keeps the sources", async () => {
    runtime.online = false;
    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByLabelText("Pack title"), "Ratios");
    await user.click(screen.getByRole("button", { name: "Paste text" }));
    fireEvent.change(screen.getByLabelText("Pasted text"), { target: { value: "x ".repeat(200) } });
    expect(screen.getByText("Building a pack needs the internet")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Build when online" })).toHaveProperty("disabled", false);
    await waitFor(async () => {
      const jobs = (await listJobs("g_team")).filter((job) => job.title === "Ratios");
      expect(jobs).toHaveLength(1);
      expect(await loadSources(jobs[0]!.id)).toHaveLength(1);
    });
  });

  it("saves a draft with its sources on this device", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByLabelText("Pack title"), "Geometry");
    await user.click(screen.getByRole("button", { name: "Paste text" }));
    await user.type(screen.getByLabelText("Pasted text"), "Angles in a triangle add to 180.");
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/w/g_team/library"));
    const jobs = (await listJobs("g_team")).filter((job) => job.title === "Geometry");
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ kind: "draft", title: "Geometry" });
    expect(await loadSources(jobs[0]!.id)).toHaveLength(1);
  });

  it("refuses an unsupported file in its row, linked to its remove button", async () => {
    renderPage();
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(["x"], "notes.zip", { type: "application/zip" })] } });
    expect(await screen.findByText("Zip files can't be read. Add the files inside it instead.")).toBeTruthy();
    const remove = screen.getByRole("button", { name: "Remove notes.zip" });
    expect(remove.getAttribute("aria-describedby")).toBeTruthy();
  });
});

describe("New pack: subject, level and answer style", () => {
  const SUBJECT = /Contract law, Spring Boot/;
  it("has no subject list: subject is free text, level has three options, answer style has five", async () => {
    const user = userEvent.setup();
    renderPage();
    expect(screen.queryByText("Subject profile")).toBeNull();
    expect(screen.queryByRole("option", { name: "Medicine" })).toBeNull();
    expect(screen.getByLabelText("Subject").tagName).toBe("INPUT");
    const levels = Array.from((screen.getByLabelText("Level (optional)") as HTMLSelectElement).options).map((o) => o.text);
    expect(levels).toEqual(["Not specified", "Beginner", "Intermediate", "Advanced"]);
    await user.click(screen.getByRole("button", { name: /Facts and concepts$/ }));
    expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual(["Calculations", "Facts and concepts", "Written answers", "Code", "Language practice"]);
  });

  it("detects the answer style from the subject and notes, lets the person change it, and sends all three to the build", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByLabelText("Pack title"), "Services");
    await user.type(screen.getByPlaceholderText(SUBJECT), "Spring Boot");
    await user.click(screen.getByRole("button", { name: "Paste text" }));
    fireEvent.change(screen.getByLabelText("Pasted text"), { target: { value: "In Python a function takes a variable and a loop walks an array; recursion and debug output follow from the algorithm. ".repeat(5) } });
    expect(screen.getByRole("button", { name: /Code$/ })).toBeTruthy();
    expect(screen.getByText(/Detected from your material/)).toBeTruthy();
    await user.selectOptions(screen.getByLabelText("Level (optional)"), "Advanced");
    await user.click(screen.getByRole("button", { name: /Code$/ }));
    await user.click(screen.getByRole("radio", { name: "Written answers" }));
    expect(screen.getByText("Chosen by you")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Build pack" }));
    await waitFor(() => expect(startBuild).toHaveBeenCalled());
    expect((startBuild.mock.calls as unknown as unknown[][])[0]![0]).toMatchObject({ subject: "Spring Boot", level: "Advanced", profileId: "humanities" });
  });

  it("keeps a detected medicine profile when the suggested facts style is left as it is", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByLabelText("Pack title"), "Cardiac output");
    await user.type(screen.getByPlaceholderText(SUBJECT), "Medicine");
    await user.click(screen.getByRole("button", { name: "Paste text" }));
    fireEvent.change(screen.getByLabelText("Pasted text"), {
      target: { value: "The patient had a clinical diagnosis after a symptom of low blood pressure of 80 mmHg; physiology of cardiac output and drug therapy." },
    });
    expect(screen.getByText(/Detected from your material/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Build pack" }));
    await waitFor(() => expect(startBuild).toHaveBeenCalled());
    expect((startBuild.mock.calls as unknown as unknown[][])[0]![0]).toMatchObject({ subject: "Medicine", profileId: "medicine" });
  });
});
