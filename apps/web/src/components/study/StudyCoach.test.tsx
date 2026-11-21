// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PackSchema } from "@learning-os/schema";
import { createKernel, type Env, type FunctionCall, type Kernel } from "@learning-os/kernel";
import { emptyState } from "@learning-os/learner-model";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeAdapter, testEnv } from "../../../../../packages/kernel/src/testing";
import sample from "@/packs/samples/sample-math-8.json";
import { TooltipProvider } from "@/components/ui/tooltip";
import { notesStore } from "@/notes/notes";

const world = vi.hoisted(() => ({ kernel: null as Kernel | null }));
vi.mock("@/ai/runtime", () => ({ getKernel: () => world.kernel, useRuntime: () => ({ device: "ready", online: true }), cancelQueued: vi.fn() }));
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => ({ user: { uid: "coach-learner" } }) }));

const { StudyCoach } = await import("./StudyCoach");
const { PackProvider } = await import("@/pages/pack/PackLayout");

const pack = PackSchema.parse(sample);
const call = (name: string, args: Record<string, unknown> = {}): FunctionCall => ({ name, args });

beforeEach(() => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false, onchange: null })) as never;
});
afterEach(() => {
  cleanup();
  world.kernel = null;
});

function setup(replies: ({ text?: string; functionCalls?: FunctionCall[] } | string)[], env: Partial<Env> = {}) {
  const adapter = createFakeAdapter((_req, n) => replies[Math.min(n, replies.length - 1)]!);
  world.kernel = createKernel({ adapter, env: () => testEnv(env), limits: { buckets: false, retry: false } });
  const onSaved = vi.fn();
  render(
    <TooltipProvider>
      <PackProvider
        value={{
          workspaceId: "w",
          stored: { workspaceId: "w", packId: "coach-pack", version: 1, pack, origin: "sample", savedAt: 0 },
          pack,
          state: emptyState(pack.id),
          record: vi.fn(),
          base: "/w/w/packs/coach-pack",
        }}
      >
        <StudyCoach workspaceId="w" onSaved={onSaved} />
      </PackProvider>
    </TooltipProvider>,
  );
  return { adapter, onSaved };
}

describe("StudyCoach", () => {
  it("answers 'what should I revise?' and lists the tool calls it made", async () => {
    setup([{ functionCalls: [call("learner_progress")] }, "Begin with **Two-step equations**."]);
    await userEvent.click(screen.getByRole("button", { name: "What should I revise?" }));
    expect(await screen.findByText("Two-step equations")).toBeTruthy();
    expect(screen.getByText("Ran learner_progress in code")).toBeTruthy();
    expect(screen.getByText("Cloud model wrote the answer")).toBeTruthy();
    expect(screen.getByText(/2 model calls · 1 tool call/)).toBeTruthy();
  });

  it("asks before saving, and saves a draft note only on Save", async () => {
    const { onSaved } = setup([{ functionCalls: [call("save_to_library", { title: "Revision plan", body: "Redo two-step equations." })] }, "Saved it."]);
    await userEvent.click(screen.getByRole("button", { name: "What should I revise?" }));
    const group = await screen.findByRole("group", { name: "Save this note?" });
    expect(await notesStore("coach-learner").list("w", "coach-pack")).toHaveLength(0);
    await userEvent.click(screen.getByRole("button", { name: "Save as a draft note" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(group.isConnected).toBe(false);
    const notes = await notesStore("coach-learner").list("w", "coach-pack");
    expect(notes).toHaveLength(1);
    expect(notes[0]!.body).toContain("Draft from the study coach: Revision plan");
    expect(await screen.findByText("Saved it.")).toBeTruthy();
  });

  it("saves nothing on 'Don't save'", async () => {
    const { onSaved } = setup([{ functionCalls: [call("save_to_library", { title: "Plan two", body: "Body." })] }, "Okay."]);
    await userEvent.click(screen.getByRole("button", { name: "What should I revise?" }));
    await userEvent.click(await screen.findByRole("button", { name: "Don't save" }));
    expect(await screen.findByText("Okay.")).toBeTruthy();
    expect(onSaved).not.toHaveBeenCalled();
    expect((await notesStore("coach-learner").list("w", "coach-pack")).some((n) => n.body.includes("Plan two"))).toBe(false);
  });

  it("is disabled and says why when the cloud cannot be used", () => {
    setup(["x"], { online: false });
    expect((screen.getByRole("button", { name: "What should I revise?" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/needs the cloud/)).toBeTruthy();
  });
});
