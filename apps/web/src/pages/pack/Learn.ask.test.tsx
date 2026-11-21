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
import { notesStore } from "@/notes/notes";
import { memoryStudyDeps } from "@/study/testing";
import { usePackState } from "@/study/usePackState";

const world = vi.hoisted(() => ({ kernel: null as Kernel | null }));
vi.mock("@/ai/runtime", () => ({
  getKernel: () => world.kernel,
  useRuntime: () => ({ device: "ready", online: true }),
  cancelQueued: vi.fn(async () => undefined),
}));
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => ({ user: { uid: "learner-1" } }) }));

const { Learn } = await import("./Learn");
const { PackProvider } = await import("./PackLayout");

const pack = PackSchema.parse(sample);
const CONCEPT = "two-step-equations";

beforeEach(() => {
  localStorage.clear();
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false, onchange: null })) as never;
});
afterEach(() => {
  cleanup();
  world.kernel = null;
});

function setup(options: { env?: Partial<Env>; replies?: string[]; search?: string } = {}) {
  const env = testEnv(options.env);
  const replies = options.replies ?? ["It is the blood coming back to the heart."];
  const adapter = createFakeAdapter((req, call) => ({ text: replies[Math.min(call, replies.length - 1)]!, source: req.mode === "ONLY_IN_CLOUD" ? "cloud" : "device" }));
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
        <Learn />
      </PackProvider>
    );
  }
  render(
    <TooltipProvider>
      <MemoryRouter initialEntries={[`/w/w/packs/${pack.id}/learn/${CONCEPT}${options.search ?? ""}`]}>
        <Routes>
          <Route path="/w/w/packs/:packId/learn/:conceptId" element={<Harness />} />
        </Routes>
      </MemoryRouter>
    </TooltipProvider>,
  );
  return { adapter };
}

function select(pattern: RegExp) {
  const region = screen.getByRole("region", { name: "Explanation" });
  const range = document.createRange();
  range.selectNodeContents(within(region).getByText(pattern));
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
  document.dispatchEvent(new Event("selectionchange"));
}

async function openPanel() {
  await screen.findByRole("heading", { level: 1 });
  select(/reverse order/);
  await userEvent.click(await screen.findByRole("button", { name: "Ask about this" }));
  return screen.findByRole("complementary", { name: "Questions on this page" });
}

describe("Learn: opened by the command palette", () => {
  it("?explain=simpler runs one simpler explanation on arrival and does not repeat it", async () => {
    const { adapter } = setup({ search: "?explain=simpler", replies: ["Think of it as undoing the steps."] });
    await screen.findByText("Think of it as undoing the steps.");
    expect(adapter.calls).toHaveLength(1);
    expect(JSON.stringify(adapter.calls[0]!.parts)).toMatch(/simpl/i);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(adapter.calls).toHaveLength(1);
  });
});

describe("Learn: questions on a passage", () => {
  it("needs a selection to ask, quotes it, answers on the device and keeps follow-ups in the same thread", async () => {
    const { adapter } = setup({ replies: ["First answer.", "Second answer."] });
    await screen.findByRole("heading", { level: 1 });
    const ask = screen.getByRole("button", { name: "Ask about this" }) as HTMLButtonElement;
    expect(ask.disabled).toBe(true);

    select(/reverse order/);
    await waitFor(() => expect(ask.disabled).toBe(false));
    await userEvent.click(ask);

    const panel = await screen.findByRole("complementary", { name: "Questions on this page" });
    expect(within(panel).getByText("Answered from this pack")).toBeTruthy();
    expect(within(panel).getByRole("log", { name: "Questions and answers" })).toBeTruthy();
    expect(within(panel).getByText(/reverse order/, { selector: "blockquote" })).toBeTruthy();
    const input = within(panel).getByRole("textbox", { name: "Ask a follow-up about this passage" });
    await waitFor(() => expect(document.activeElement).toBe(input));

    await userEvent.type(input, "Why in reverse?{Enter}");
    expect(await within(panel).findByText("First answer.")).toBeTruthy();
    expect(within(panel).getByRole("heading", { level: 3, name: /Why in reverse\?/ })).toBeTruthy();
    expect(await within(panel).findByRole("button", { name: /On this device/ })).toBeTruthy();
    expect(adapter.calls[0]!.mode).toBe("PREFER_ON_DEVICE");

    await userEvent.type(within(panel).getByRole("textbox"), "Can you give an example?{Enter}");
    expect(await within(panel).findByText("Second answer.")).toBeTruthy();
    expect(adapter.calls).toHaveLength(2);
    expect(adapter.calls[1]!.history).toBeUndefined();
    const second = adapter.calls[1]!.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n");
    expect(second).toContain("<<<DATA THREAD");
    expect(second).toContain("Why in reverse?");
    // One thread: still one quoted passage.
    expect(within(panel).getAllByText(/reverse order/, { selector: "blockquote" })).toHaveLength(1);
  });

  it("offers the cloud for more after a device answer, with the Uses the cloud hint, and runs it as the cloud", async () => {
    const { adapter } = setup();
    const panel = await openPanel();
    await userEvent.type(within(panel).getByRole("textbox"), "What?{Enter}");
    await within(panel).findByText("It is the blood coming back to the heart.");
    expect(within(panel).getByText("Uses the cloud")).toBeTruthy();
    await userEvent.click(within(panel).getByRole("button", { name: /Ask the cloud for more/ }));
    await waitFor(() => expect(adapter.calls).toHaveLength(2));
    expect(adapter.calls[1]!.mode).toBe("ONLY_IN_CLOUD");
    expect(await within(panel).findByRole("button", { name: /^Cloud/ })).toBeTruthy();
  });

  it("does not offer the cloud in a device-only workspace, and answers on the device", async () => {
    const { adapter } = setup({ env: { policyDeviceOnly: true } });
    const panel = await openPanel();
    await userEvent.type(within(panel).getByRole("textbox"), "What?{Enter}");
    await within(panel).findByText("It is the blood coming back to the heart.");
    expect(within(panel).queryByRole("button", { name: /Ask the cloud for more/ })).toBeNull();
    expect(adapter.calls[0]!.mode).toBe("ONLY_ON_DEVICE");
  });

  it("saves an answer to this pack's notes, kept on this device and private to the person", async () => {
    setup();
    const panel = await openPanel();
    await userEvent.type(within(panel).getByRole("textbox"), "What?{Enter}");
    await within(panel).findByText("It is the blood coming back to the heart.");
    await userEvent.click(within(panel).getByRole("button", { name: "Save to notes" }));
    await within(panel).findByRole("button", { name: "Saved to notes" });
    const notes = await notesStore("learner-1").list("w", pack.id);
    expect(notes).toHaveLength(1);
    expect(notes[0]!.body).toContain("**What?**");
    expect(notes[0]!.body).toContain("It is the blood coming back to the heart.");
    expect(await notesStore("someone-else").list("w", pack.id)).toHaveLength(0);
  });

  it("closes with Close", async () => {
    setup();
    const panel = await openPanel();
    await userEvent.click(within(panel).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("complementary", { name: "Questions on this page" })).toBeNull();
  });
});
