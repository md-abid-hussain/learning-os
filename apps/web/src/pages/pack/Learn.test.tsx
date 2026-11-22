// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { PackSchema } from "@learning-os/schema";
import { createKernel, type Env, type Kernel } from "@learning-os/kernel";
import { createFakeAdapter, testEnv } from "../../../../../packages/kernel/src/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sample from "@/packs/samples/sample-math-8.json";
import { TooltipProvider } from "@/components/ui/tooltip";
import { deleteNotesStore, notesStore } from "@/notes/notes";
import { memoryStudyDeps } from "@/study/testing";
import { usePackState } from "@/study/usePackState";

const world = vi.hoisted(() => ({ kernel: null as Kernel | null, toast: vi.fn() }));
vi.mock("sonner", () => ({ toast: world.toast }));
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => ({ user: { uid: "learner-1" } }) }));
vi.mock("@/ai/runtime", () => ({
  getKernel: () => world.kernel,
  useRuntime: () => ({ device: "ready", online: true }),
  cancelQueued: vi.fn(async () => undefined),
}));

const { Learn } = await import("./Learn");
const { PackProvider } = await import("./PackLayout");

const pack = PackSchema.parse(sample);
const CONCEPT = "two-step-equations";

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  world.toast.mockClear();
  await deleteNotesStore("learner-1");
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false, onchange: null })) as never;
});
afterEach(() => {
  cleanup();
  world.kernel = null;
});

function setup(options: { env?: Partial<Env>; language?: string; reply?: string } = {}) {
  const env = testEnv(options.env);
  const source = env.device === "ready" ? "device" : "cloud";
  const adapter = createFakeAdapter(() => ({ text: options.reply ?? "Think of a seesaw.", source }), source);
  world.kernel = createKernel({ adapter, env: () => env, limits: { buckets: false, retry: false } });
  const deps = memoryStudyDeps();
  const usedPack = { ...pack, language: options.language ?? "en" };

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
        <Learn />
      </PackProvider>
    );
  }
  render(
    <TooltipProvider>
      <MemoryRouter initialEntries={[`/w/w/packs/${usedPack.id}/learn/${CONCEPT}`]}>
        <Routes>
          <Route path="/w/w/packs/:packId/learn/:conceptId" element={<Harness />} />
        </Routes>
      </MemoryRouter>
    </TooltipProvider>,
  );
  return { adapter, deps };
}

describe("Learn", () => {
  it("shows the concept as the only h1, with the pack text at the chosen level and no AI call or badge", async () => {
    const { adapter } = setup();
    expect(await screen.findByRole("heading", { level: 1, name: "Solving two-step equations" })).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("region", { name: "Explanation" }).textContent).toContain("two-step equation");

    await userEvent.click(screen.getByRole("radio", { name: "Simple" }));
    expect(screen.getByRole("region", { name: "Explanation" }).textContent).toContain("Always do the adding and subtracting first");
    await userEvent.click(screen.getByRole("radio", { name: "Deep" }));
    expect(screen.getByRole("region", { name: "Explanation" }).textContent).toContain("Three details cause most mistakes");

    expect(adapter.calls).toHaveLength(0);
    expect(screen.queryByRole("button", { name: /On this device|Cloud/ })).toBeNull();
  });

  it("says before it runs that an explanation runs on this device, then streams it with the on-device badge and writes an explained event", async () => {
    const { adapter, deps } = setup();
    await screen.findByRole("heading", { level: 1 });
    expect(screen.getByText("Runs on this device")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Analogy" }));
    expect(await screen.findByText("Think of a seesaw.")).toBeTruthy();
    expect(await screen.findByRole("button", { name: /On this device/ })).toBeTruthy();

    expect(adapter.calls).toHaveLength(1);
    expect(adapter.calls[0]!.mode).toBe("PREFER_ON_DEVICE");
    const parts = adapter.calls[0]!.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n");
    expect(parts).toContain("<<<DATA PASSAGE");
    expect(parts).toContain("everyday analogy");

    await waitFor(async () => {
      const events = await deps.events.readAll(pack.id);
      expect(events.filter((e) => e.type === "explained" && e.conceptId === CONCEPT)).toHaveLength(1);
      expect(events.find((e) => e.type === "explained")!.durationMs).toBeGreaterThanOrEqual(0);
    });
  });

  it("offers Simpler and Another analogy after a result, and runs the next one with the earlier answer as data", async () => {
    const { adapter } = setup();
    await screen.findByRole("heading", { level: 1 });
    await userEvent.click(screen.getByRole("button", { name: "Analogy" }));
    await screen.findByText("Think of a seesaw.");
    await userEvent.click(screen.getByRole("button", { name: "Another analogy" }));
    await waitFor(() => expect(adapter.calls).toHaveLength(2));
    const second = adapter.calls[1]!.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n");
    expect(second).toContain("<<<DATA PREVIOUS");
    expect(second).toContain("Think of a seesaw.");
    // One in the bar and one under the result.
    expect(screen.getAllByRole("button", { name: "Simpler" })).toHaveLength(2);
  });

  it("explains only the selected words when there is a selection", async () => {
    const { adapter } = setup();
    await screen.findByRole("heading", { level: 1 });
    const region = screen.getByRole("region", { name: "Explanation" });
    const node = within(region).getByText(/reverse order/);
    const range = document.createRange();
    range.selectNodeContents(node);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
    expect(await screen.findByText("Explain selection", { selector: "h2" })).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Step by step" }));
    await waitFor(() => expect(adapter.calls).toHaveLength(1));
    const passage = adapter.calls[0]!.parts.map((p) => (p.type === "text" ? p.text : "")).find((t) => t.startsWith("<<<DATA PASSAGE"))!;
    expect(passage).toContain("reverse order");
    expect(passage).not.toContain("With a division");
  });

  it("runs in the cloud with no local model, says so before running, and badges the result Cloud", async () => {
    const { adapter } = setup({ env: { device: "unavailable" } });
    await screen.findByRole("heading", { level: 1 });
    expect(screen.getByText("Uses the cloud")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Example" }));
    await screen.findByText("Think of a seesaw.");
    expect(await screen.findByRole("button", { name: /^Cloud/ })).toBeTruthy();
    expect(adapter.calls[0]!.mode).toBe("ONLY_IN_CLOUD");
  });

  it("waits in the queue offline with no local model, and shows the queued card with Cancel", async () => {
    const { adapter } = setup({ env: { device: "unavailable", online: false } });
    await screen.findByRole("heading", { level: 1 });
    expect(screen.getByText("Waits until you're online")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Simpler" }));
    expect(await screen.findByText("You're offline. This will run when you're back online.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
    expect(adapter.calls).toHaveLength(0);
  });

  it("sends a pack in another language to the cloud and says the device answers in English only", async () => {
    const { adapter } = setup({ language: "hi" });
    await screen.findByRole("heading", { level: 1 });
    await userEvent.click(screen.getByRole("button", { name: "Simpler" }));
    await screen.findByText("Think of a seesaw.");
    expect(adapter.calls[0]!.mode).toBe("ONLY_IN_CLOUD");
    expect(await screen.findByText("On-device answers are in English, so the cloud answered this one.")).toBeTruthy();
  });

  it("moves to the explain bar when E is pressed in the reader, and not when typing elsewhere", async () => {
    setup();
    await screen.findByRole("heading", { level: 1 });
    const region = screen.getByRole("region", { name: "Explanation" });
    region.focus();
    await userEvent.keyboard("e");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Simpler" }));
  });

  it("keeps a finished explanation when the page is opened again in the same visit", async () => {
    setup();
    await screen.findByRole("heading", { level: 1 });
    await userEvent.click(screen.getByRole("button", { name: "Simpler" }));
    expect(await screen.findByText("Think of a seesaw.")).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Close" })).toBeTruthy();

    cleanup();
    const { adapter } = setup();
    expect(await screen.findByText("Think of a seesaw.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
    expect(adapter.calls).toHaveLength(0);
  });

  it("drops a finished explanation on Close, and does not bring it back", async () => {
    setup();
    await screen.findByRole("heading", { level: 1 });
    await userEvent.click(screen.getByRole("button", { name: "Simpler" }));
    await screen.findByText("Think of a seesaw.");
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByText("Think of a seesaw.")).toBeNull();

    cleanup();
    setup();
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByText("Think of a seesaw.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
  });

  it("saves a highlight of the selected words and undo removes it", async () => {
    setup();
    await screen.findByRole("heading", { level: 1 });
    expect((screen.getByRole("button", { name: "Highlight" }) as HTMLButtonElement).disabled).toBe(true);
    const region = screen.getByRole("region", { name: "Explanation" });
    const node = within(region).getByText(/reverse order/);
    const range = document.createRange();
    range.selectNodeContents(node);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
    const highlight = await screen.findByRole("button", { name: "Highlight" });
    expect((highlight as HTMLButtonElement).disabled).toBe(false);
    const painted: Range[] = [];
    class FakeHighlight {
      add(next: Range) {
        painted.push(next);
      }
      delete(next: Range) {
        const at = painted.indexOf(next);
        if (at >= 0) painted.splice(at, 1);
      }
    }
    const host = globalThis as { Highlight?: unknown; CSS?: { highlights?: Map<string, FakeHighlight> } };
    const previousHighlight = host.Highlight;
    const previousRegistry = host.CSS?.highlights;
    host.Highlight = FakeHighlight;
    host.CSS ??= {};
    host.CSS.highlights = new Map();
    // Pressing the toolbar button clears the browser selection. The mark still uses the range from when the words were selected.
    document.getSelection()!.removeAllRanges();
    await userEvent.click(highlight);
    await waitFor(async () => {
      const notes = await notesStore("learner-1").list("w", pack.id);
      expect(notes.some((note) => note.kind === "highlight" && note.anchor?.includes("reverse order"))).toBe(true);
    });
    expect(painted.some((item) => item.toString().includes("reverse order"))).toBe(true);
    expect(world.toast).toHaveBeenCalledWith("Highlighted and saved to Notes", expect.objectContaining({ action: expect.objectContaining({ label: "Undo" }) }));
    const options = world.toast.mock.calls.at(-1)?.[1] as { action: { onClick(): void } };
    options.action.onClick();
    expect(painted).toHaveLength(0);
    host.Highlight = previousHighlight;
    if (host.CSS) host.CSS.highlights = previousRegistry;
    await waitFor(async () => {
      const notes = await notesStore("learner-1").list("w", pack.id);
      expect(notes.filter((note) => note.kind === "highlight")).toHaveLength(0);
    });
  });

  it("saves the explanation to notes with where it ran", async () => {
    setup();
    await screen.findByRole("heading", { level: 1 });
    await userEvent.click(screen.getByRole("button", { name: "Simpler" }));
    await screen.findByText("Think of a seesaw.");
    await userEvent.click(screen.getByRole("button", { name: "Save to notes" }));
    expect(await screen.findByRole("button", { name: "Saved to notes" })).toBeTruthy();
    const notes = await notesStore("learner-1").list("w", pack.id);
    expect(notes).toHaveLength(1);
    expect(notes[0]?.conceptId).toBe(CONCEPT);
    expect(notes[0]?.ranOn).toBe("device");
    expect(notes[0]?.body).toContain("Think of a seesaw.");
    expect(notes[0]?.body).toContain("Simpler");
  });

  it("drops a finished explanation when the explanation level changes", async () => {
    setup();
    await screen.findByRole("heading", { level: 1 });
    await userEvent.click(screen.getByRole("button", { name: "Simpler" }));
    await screen.findByText("Think of a seesaw.");
    await userEvent.click(screen.getByRole("radio", { name: "Simple" }));
    expect(screen.queryByText("Think of a seesaw.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
  });

  it("links to the previous concept and to practice for this concept", async () => {
    setup();
    await screen.findByRole("heading", { level: 1 });
    expect(screen.getByRole("link", { name: /Previous: Solving one-step equations/ }).getAttribute("href")).toBe(`/w/w/packs/${pack.id}/learn/one-step-equations`);
    expect(screen.getByRole("link", { name: /Practice this concept/ }).getAttribute("href")).toBe(`/w/w/packs/${pack.id}/practice/${CONCEPT}`);
  });
});
