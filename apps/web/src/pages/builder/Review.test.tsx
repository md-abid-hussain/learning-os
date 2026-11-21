// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { PackSchema, type Pack } from "@learning-os/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sample from "@/packs/samples/sample-math-8.json";
import { MemoryPackRepository } from "@/packs/memoryRepository";
import { setPackRepository } from "@/packs/store";
import { TooltipProvider } from "@/components/ui/tooltip";
import { WorkspaceContext, type WorkspaceState } from "@/shell/WorkspaceContext";
import { buildDock } from "@/shell/nav";

const toast = vi.hoisted(() => Object.assign(vi.fn(), { message: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
const runtime = vi.hoisted(() => ({ device: "unsupported", online: true }));
vi.mock("@/ai/runtime", () => ({ useRuntime: () => runtime }));
vi.mock("@/ai/buildStore", () => ({ indexedDbCheckpointStore: { load: async () => undefined } }));
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => ({ user: { uid: "olive" } }) }));
const publish = vi.hoisted(() => vi.fn(async () => ({ packId: "p", version: 1, chunks: 2, localSaved: true })));
vi.mock("@/packs/cloud", () => ({ publishToWorkspace: publish, messageFor: () => "That didn't work. Try again." }));
vi.mock("@/firebase", () => ({ getServices: () => null }));

const { ReviewLayout, ReviewIndex } = await import("./ReviewLayout");
const { ConceptEditor } = await import("./ConceptEditor");
const { QuestionEditor } = await import("./QuestionEditor");

const workspace = { id: "g_team", name: "Bright Path", type: "group", role: "teacher" } as unknown as WorkspaceState["workspace"];
const state: WorkspaceState = { workspace, workspaces: [workspace], kind: "teacher", dock: buildDock("teacher"), admin: false, personalId: "p_me" };
const pack: Pack = PackSchema.parse(sample);
let repo: MemoryPackRepository;

function renderAt(path: string) {
  return render(
    <TooltipProvider>
      <WorkspaceContext value={state}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/w/:wid/builder/:packId/review" element={<ReviewLayout />}>
              <Route index element={<ReviewIndex />} />
              <Route path="concept/:itemId" element={<ConceptEditor />} />
              <Route path="question/:itemId" element={<QuestionEditor />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </WorkspaceContext>
    </TooltipProvider>,
  );
}
const base = `/w/g_team/builder/${pack.id}/review`;

beforeEach(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false, onchange: null })) as never;
  localStorage.clear();
  repo = new MemoryPackRepository();
  setPackRepository(repo);
  runtime.online = true;
  publish.mockClear();
  toast.mockClear();
});
afterEach(() => {
  cleanup();
  setPackRepository(null);
});

describe("Review", () => {
  it("opens at the first concept and saves an edit to the local draft, re-validated against the pack format", async () => {
    await repo.save("g_team", pack, { version: 1, origin: "local" });
    renderAt(base);
    const summary = (await screen.findByLabelText("One-line summary")) as HTMLInputElement;
    expect(summary.value).toBe(pack.concepts[0]!.summary);
    fireEvent.change(summary, { target: { value: "Undo the operations in reverse order." } });
    await waitFor(async () => expect((await repo.get("g_team", pack.id))?.pack.concepts[0]!.summary).toBe("Undo the operations in reverse order."));
    expect((await repo.get("g_team", pack.id))?.origin).toBe("local");
    expect(screen.getAllByText("Edited").length).toBeGreaterThan(0);

    // An empty summary would break the pack: refused, said in the field, and the saved draft keeps the last good text.
    fireEvent.change(summary, { target: { value: "" } });
    expect((await screen.findByRole("alert")).textContent).toBe("This can't be empty.");
    expect((await repo.get("g_team", pack.id))?.pack.concepts[0]!.summary).toBe("Undo the operations in reverse order.");
  });

  it("blocks publishing while a hint gives the answer away, listing the item, and publishes once it is fixed", async () => {
    const user = userEvent.setup();
    const q = pack.questions.find((x) => x.type === "mcq")!;
    const leaking = PackSchema.parse({ ...pack, questions: pack.questions.map((x) => (x.id === q.id ? { ...x, hintLadder: [`The answer is ${x.answer}`] } : x)) });
    await repo.save("g_team", leaking, { version: 1, origin: "local" });
    renderAt(`${base}/question/${q.id}`);
    expect(await screen.findByText("1 thing needs your review")).toBeTruthy();
    expect(screen.getByText(/Hint 1 is very close to the answer/)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Publish…" }));
    const blocked = await screen.findByRole("dialog");
    expect(within(blocked).getByText("Fix 1 thing before publishing")).toBeTruthy();
    await user.click(within(blocked).getAllByRole("button", { name: "Close" }).at(-1)!);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    fireEvent.change(screen.getByLabelText("Hint 1"), { target: { value: "Think about the first step." } });
    await waitFor(() => expect(screen.getByText("Ready to publish")).toBeTruthy());
    await user.click(screen.getByRole("button", { name: "Publish…" }));
    const ready = await screen.findByRole("dialog");
    expect(within(ready).getByText("Publish version 1?")).toBeTruthy();
    expect(within(ready).getByText(/can't be edited; to change something later, publish version 2/)).toBeTruthy();
    await user.click(within(ready).getByRole("button", { name: "Publish to Bright Path" }));
    expect(publish).toHaveBeenCalledWith("olive", "g_team", pack.id, 1, undefined);
  });

  it("will not publish offline, and says so", async () => {
    runtime.online = false;
    const user = userEvent.setup();
    await repo.save("g_team", pack, { version: 1, origin: "local" });
    renderAt(`${base}/concept/${pack.concepts[0]!.id}?publish=1`);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Publishing needs the internet.")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Publish to Bright Path" })).toHaveProperty("disabled", true);
    await user.keyboard("{Escape}");
  });

  it("keeps a published version read-only, and starts the next version as an editable copy with the same ids", async () => {
    const user = userEvent.setup();
    await repo.save("g_team", pack, { version: 1, origin: "cloud" });
    renderAt(`${base}/concept/${pack.concepts[0]!.id}`);
    expect(await screen.findByText("Version 1 is published, so it can't be edited")).toBeTruthy();
    expect((screen.getByLabelText("One-line summary") as HTMLInputElement).disabled).toBe(true);
    await user.click(screen.getByRole("button", { name: "Edit as version 2" }));
    await waitFor(async () => expect((await repo.get("g_team", pack.id))?.version).toBe(2));
    const next = await repo.get("g_team", pack.id);
    expect(next?.origin).toBe("local");
    expect(next?.pack.concepts.map((c) => c.id)).toEqual(pack.concepts.map((c) => c.id));
    expect(next?.pack.questions.map((x) => x.id)).toEqual(pack.questions.map((x) => x.id));
    // Version 1 is untouched.
    expect((await repo.get("g_team", pack.id, 1))?.origin).toBe("cloud");
    await waitFor(() => expect((screen.getByLabelText("One-line summary") as HTMLInputElement).disabled).toBe(false));
  });

  it("deletes a question with an Undo that puts it back where it was", async () => {
    const user = userEvent.setup();
    await repo.save("g_team", pack, { version: 1, origin: "local" });
    const q = pack.questions[1]!;
    renderAt(`${base}/question/${q.id}`);
    await user.click(await screen.findByRole("button", { name: "Delete" }));
    await waitFor(async () => expect((await repo.get("g_team", pack.id))?.pack.questions.some((x) => x.id === q.id)).toBe(false));
    const [message, options] = toast.mock.calls.at(-1) as unknown as [string, { action: { onClick(): void } }];
    expect(message).toMatch(/deleted/);
    options.action.onClick();
    await waitFor(async () => expect((await repo.get("g_team", pack.id))?.pack.questions.map((x) => x.id)).toEqual(pack.questions.map((x) => x.id)));
  });
});
