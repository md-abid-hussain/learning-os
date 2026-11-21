// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { PackSchema } from "@learning-os/schema";
import { createKernel, type Env, type Kernel } from "@learning-os/kernel";
import { createFakeAdapter, testEnv, type FakeReply } from "../../../../packages/kernel/src/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sample from "@/packs/samples/sample-math-8.json";
import { TooltipProvider } from "@/components/ui/tooltip";
import { notesStore } from "@/notes/notes";
import { WorkspaceContext, type WorkspaceState } from "@/shell/WorkspaceContext";
import { clearPolicyState, followWorkspace, setWorkspacePolicy } from "@/workspace/policyStore";
import { DEFAULT_WORKSPACE_POLICY } from "@/workspace/policy";

const world = vi.hoisted(() => ({ kernel: null as Kernel | null, listeners: new Set<(job: unknown, result: unknown) => void>() }));
vi.mock("@/ai/runtime", () => ({
  getKernel: () => world.kernel,
  useRuntime: () => ({ device: "ready", online: true }),
  cancelQueued: vi.fn(async () => undefined),
  onQueuedJobDone: (listener: (job: unknown, result: unknown) => void) => {
    world.listeners.add(listener);
    return () => void world.listeners.delete(listener);
  },
}));
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => ({ user: { uid: "learner-1" } }) }));

const pack = PackSchema.parse(sample);
vi.mock("@/packs/store", () => ({
  usePackRecord: (_workspace: unknown, packId: string) => ({
    load: packId ? { status: "ready", value: { workspaceId: "w", packId, version: 1, pack, origin: "sample", savedAt: 0 } } : { status: "ready", value: null },
  }),
}));

const { Research } = await import("./Research");

const ANSWER = "Venous return is the blood flowing back to the heart. It sets preload.";
const bytes = (s: string) => new TextEncoder().encode(s).length;
const grounded: FakeReply = {
  text: ANSWER,
  groundingSources: [
    { uri: "https://example.org/heart", title: "Heart failure overview" },
    { uri: "https://example.org/cardiac", title: "Cardiac output" },
  ],
  groundingSupports: [
    { end: bytes("Venous return is the blood flowing back to the heart."), sources: [0] },
    { end: bytes(ANSWER), sources: [1] },
  ],
};

beforeEach(() => {
  localStorage.clear();
  clearPolicyState();
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false, onchange: null })) as never;
});
afterEach(() => {
  cleanup();
  world.kernel = null;
  world.listeners.clear();
});

function setup(options: { env?: Partial<Env>; reply?: FakeReply; url?: string } = {}) {
  const env = testEnv(options.env);
  const adapter = createFakeAdapter(() => options.reply ?? grounded, "cloud");
  world.kernel = createKernel({
    adapter,
    env: () => env,
    onJobDone: (job, result) => world.listeners.forEach((listener) => listener(job, result)),
    limits: { buckets: false, retry: false },
  });
  const workspace = { workspace: { id: "w", type: "personal", name: "Personal" } } as unknown as WorkspaceState;
  render(
    <TooltipProvider>
      <WorkspaceContext value={workspace}>
        <MemoryRouter initialEntries={[options.url ?? "/w/w/research"]}>
          <Routes>
            <Route path="/w/w/research" element={<Research />} />
          </Routes>
        </MemoryRouter>
      </WorkspaceContext>
    </TooltipProvider>,
  );
  return { adapter, env };
}

describe("Research", () => {
  it("says it uses the cloud before anything runs, then shows the answer with numbered chips, the source list and the caution", async () => {
    const { adapter } = setup();
    expect(screen.getByText("Answers from the web with sources. Uses the cloud.")).toBeTruthy();
    await userEvent.type(screen.getByRole("textbox", { name: "Research question" }), "What is venous return?");
    expect(screen.getByText("Uses the cloud")).toBeTruthy();
    expect(adapter.calls).toHaveLength(0);

    await userEvent.click(screen.getByRole("button", { name: "Research" }));
    expect(await screen.findByText(/Venous return is the blood flowing back/)).toBeTruthy();
    expect(adapter.calls[0]!.searchGrounding).toBe(true);

    const chip1 = await screen.findByRole("link", { name: "Source 1: Heart failure overview" });
    expect(chip1.getAttribute("href")).toBe("#source-1");
    expect(screen.getByRole("link", { name: "Source 2: Cardiac output" }).getAttribute("href")).toBe("#source-2");
    expect(await screen.findByRole("button", { name: /^Cloud/ })).toBeTruthy();

    const list = screen.getByRole("list");
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]!.id).toBe("source-1");
    const link = within(items[0]!).getByRole("link");
    expect(link.getAttribute("href")).toBe("https://example.org/heart");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(screen.getByText("Web sources can be wrong. Check anything important with your teacher or textbook.")).toBeTruthy();
  });

  it("saves the answer as a note on the pack it came from, with its sources", async () => {
    setup({ url: `/w/w/research?q=${encodeURIComponent("Two-step equations")}&pack=${pack.id}&concept=two-step-equations` });
    expect((screen.getByRole("textbox", { name: "Research question" }) as HTMLInputElement).value).toBe("Two-step equations");
    await userEvent.click(screen.getByRole("button", { name: "Research" }));
    await userEvent.click(await screen.findByRole("button", { name: "Save as a note" }));
    await screen.findByRole("button", { name: "Saved as a note" });
    const [note] = await notesStore("learner-1").list("w", pack.id);
    expect(note!.conceptId).toBe("two-step-equations");
    expect(note!.body).toContain("**Research: Two-step equations**");
    expect(note!.body).toContain("1. [Heart failure overview](https://example.org/heart)");
    expect(note!.body).toContain("[1]");
    expect(note!.body).not.toContain("#source-");
  });

  it("offers no save when the question did not come from a pack", async () => {
    setup();
    await userEvent.type(screen.getByRole("textbox", { name: "Research question" }), "What is venous return?");
    await userEvent.click(screen.getByRole("button", { name: "Research" }));
    await screen.findByRole("link", { name: "Source 1: Heart failure overview" });
    expect(screen.queryByRole("button", { name: "Save as a note" })).toBeNull();
    expect(screen.getByText(/start Research from a concept/)).toBeTruthy();
  });

  it("is switched off in a device-only workspace, with the reason, and sends nothing", async () => {
    followWorkspace("w", "learner", false);
    setWorkspacePolicy("w", { ...DEFAULT_WORKSPACE_POLICY, deviceOnly: true });
    const { adapter } = setup({ env: { policyDeviceOnly: true } });
    expect(screen.getByText("Research is switched off in this workspace")).toBeTruthy();
    await userEvent.type(screen.getByRole("textbox", { name: "Research question" }), "What is venous return?");
    expect((screen.getByRole("button", { name: "Research" }) as HTMLButtonElement).disabled).toBe(true);
    expect(adapter.calls).toHaveLength(0);
  });

  it("is paused when the allowance is used up", async () => {
    setup({ env: { cloudBudgetExhausted: true } });
    await userEvent.type(screen.getByRole("textbox", { name: "Research question" }), "What is venous return?");
    expect((screen.getByRole("button", { name: "Research" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("waits offline, then shows the answer when the queued job has run", async () => {
    const { adapter, env } = setup({ env: { online: false } });
    await userEvent.type(screen.getByRole("textbox", { name: "Research question" }), "What is venous return?");
    expect(screen.getByText("You're offline. This will run when you're back online.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Research" }));
    await screen.findByRole("button", { name: "Cancel" });
    expect(adapter.calls).toHaveLength(0);

    // The connection comes back: the Kernel runs the waiting question and tells the screen.
    env.online = true;
    expect(await world.kernel!.drain()).toBe(1);
    expect(adapter.calls[0]!.searchGrounding).toBe(true);
    expect(await screen.findByRole("link", { name: "Source 1: Heart failure overview" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
  });
});
