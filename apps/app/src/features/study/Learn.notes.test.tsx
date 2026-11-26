// @vitest-environment jsdom
import { PackSchema } from "@learning-os/schema";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { Toaster as Sonner, toast } from "sonner";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/data/db";
import { MotionProvider } from "@/lib/motion";
import sample from "./lib/fixtures/sample-math-8.json";
import { stateFrom } from "./lib/testing";

const pack = PackSchema.parse(sample);
const concept = pack.concepts[0]!;

// Stable objects: Learn puts these in effect dependencies.
const stable = vi.hoisted(() => ({ pack: null as unknown, packApi: null as unknown, run: { state: { status: "idle" }, run: () => undefined, reset: () => undefined, stop: () => undefined } }));
stable.packApi = { pack, base: "/study/sample-math-8", state: stateFrom([]), record: async () => ({}) };
vi.mock("./PackLayout", () => ({ usePack: () => stable.packApi }));
vi.mock("@/kernel/useKernelRun", () => ({ useKernelRun: () => stable.run }));
vi.mock("@/kernel/runtime", () => ({ trackedKernel: () => null, getKernel: () => null, useRuntime: () => ({ online: true, device: "ready" }) }));
vi.mock("./ui/DrawThis", () => ({ DrawThis: () => null }));

import { Component as Learn } from "./Learn";

const open = () =>
  render(
    <MotionProvider initial="off">
      <MemoryRouter initialEntries={[`/study/${pack.id}/learn/${concept.id}`]}>
        <Routes>
          <Route path="/study/:packId/learn/:conceptId" element={<Learn />} />
        </Routes>
        <Sonner />
      </MemoryRouter>
    </MotionProvider>,
  );

beforeAll(() => {
  Element.prototype.setPointerCapture ??= () => {};
  Element.prototype.releasePointerCapture ??= () => {};
  // jsdom lays nothing out: the floating Highlight button needs a rectangle for the selection.
  Range.prototype.getBoundingClientRect = () => ({ top: 100, left: 100, width: 50, height: 20, right: 150, bottom: 120, x: 100, y: 100, toJSON: () => ({}) }) as DOMRect;
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
});
afterEach(async () => {
  toast.dismiss();
  await waitFor(() => expect(screen.queryAllByRole("button", { name: "Undo" })).toHaveLength(0));
  cleanup();
  await db.notes.clear();
});

describe("saving from Learn", () => {
  it("Save to notes keeps the explanation, and Undo takes it back", async () => {
    open();
    const save = await screen.findByRole("button", { name: /Save to notes/ });
    await waitFor(() => expect((save as HTMLButtonElement).disabled).toBe(false)); // disabled until the unit's links are read
    fireEvent.click(save);
    await waitFor(async () => expect(await db.notes.count()).toBe(1));
    const [saved] = await db.notes.toArray();
    expect(saved).toMatchObject({ source: "explanation", conceptId: concept.id, level: "standard", text: concept.explanations.standard });
    fireEvent.click((await screen.findAllByRole("button", { name: "Undo" })).at(-1)!);
    await waitFor(async () => expect(await db.notes.count()).toBe(0));
  });

  it("Highlight saves the selected words as a highlight, and Undo removes it", async () => {
    open();
    const reader = (await screen.findByText(/is a letter that stands for a number/)).closest("p") as HTMLElement;
    const range = document.createRange();
    range.selectNodeContents(reader);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    await act(async () => void document.dispatchEvent(new Event("selectionchange")));
    const highlight = await screen.findByRole("button", { name: /Highlight/ });
    await waitFor(() => expect((highlight as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(highlight);
    await waitFor(async () => expect(await db.notes.count()).toBe(1));
    const [saved] = await db.notes.toArray();
    expect(saved).toMatchObject({ source: "highlight", conceptId: concept.id });
    expect(saved!.quote).toMatch(/letter that stands for a number/);
    fireEvent.click((await screen.findAllByRole("button", { name: "Undo" }))[0]!);
    await waitFor(async () => expect(await db.notes.count()).toBe(0));
  });
});
