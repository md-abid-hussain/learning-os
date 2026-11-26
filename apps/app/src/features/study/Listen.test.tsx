// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { MotionProvider } from "@/lib/motion";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryAudioStore, setAudioStore, type LessonMeta } from "@/features/audio/lib/store";

vi.mock("./PackLayout", () => ({
  usePack: () => ({
    pack: {
      id: "p1",
      title: "Gettysburg",
      language: "en",
      concepts: [
        { id: "c1", title: "Founding principles", summary: "s", explanations: { simple: "x", standard: "x", deep: "x" } },
        { id: "c2", title: "Equality", summary: "s", explanations: { simple: "x", standard: "x", deep: "x" } },
      ],
    },
  }),
}));
vi.mock("@/features/audio/AudioPlayer", () => ({
  AudioPlayer: ({ title }: { title: string }) => <div data-testid="player">{title}</div>,
  spoken: () => "1 min",
}));
vi.mock("@/kernel/runtime", () => ({ trackedKernel: () => null }));

import { Component as Listen } from "./Listen";

const meta = (over: Partial<LessonMeta>): LessonMeta => ({
  workspaceId: "device",
  packId: "p1",
  lessonId: "l1",
  conceptId: "c1",
  packVersion: 1,
  mode: "narration",
  title: "Founding principles",
  lines: [{ speaker: "Teacher", text: "Hello there.", startMs: 0 }],
  durationMs: 60_000,
  bytes: 3,
  checksum: "a".repeat(64),
  createdAt: 1,
  ...over,
});

const open = () =>
  render(
    <MotionProvider initial="off">
      <MemoryRouter>
        <Listen />
      </MemoryRouter>
    </MotionProvider>,
  );

beforeEach(() => setAudioStore(new MemoryAudioStore()));
afterEach(() => {
  cleanup();
  setAudioStore(null);
});

describe("Listen", () => {
  it("says there is no audio yet and offers to make one", async () => {
    open();
    await screen.findByText("No audio lessons yet");
    expect(screen.getByRole("button", { name: /Make audio lesson/ })).toBeTruthy();
  });

  it("plays the newest saved lesson, lists the others, and removes one", async () => {
    const store = new MemoryAudioStore();
    await store.put(meta({ lessonId: "l1", title: "Older", createdAt: 1 }), new Uint8Array([1]));
    await store.put(meta({ lessonId: "l2", title: "Newer", createdAt: 2, conceptId: "c2" }), new Uint8Array([1]));
    setAudioStore(store);
    open();
    await waitFor(() => expect(screen.getByTestId("player").textContent).toBe("Newer"));
    expect(screen.getByText("Audio in this unit")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove Newer" }));
    // Asked first, and Keep it leaves the lesson where it is.
    fireEvent.click(await screen.findByRole("button", { name: "Keep it" }));
    expect((await store.list("device", "p1")).length).toBe(2);
    fireEvent.click(screen.getByRole("button", { name: "Remove Newer" }));
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    await waitFor(() => expect(screen.getByTestId("player").textContent).toBe("Older"));
    expect((await store.list("device", "p1")).map((m) => m.lessonId)).toEqual(["l1"]);
  });

  it("does not list a unit overview among the concept lessons", async () => {
    const store = new MemoryAudioStore();
    await store.put(meta({ lessonId: "o1", title: "Overview", conceptId: "overview" }), new Uint8Array([1]));
    setAudioStore(store);
    open();
    await screen.findByText("No audio lessons yet");
  });

  it("says AI is not set up when there is no Kernel", async () => {
    open();
    await screen.findByText("No audio lessons yet");
    fireEvent.click(screen.getByRole("button", { name: /Make audio lesson/ }));
    await screen.findByText(/AI is not set up/);
  });
});
