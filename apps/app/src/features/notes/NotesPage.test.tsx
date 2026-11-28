import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { Toaster as Sonner } from "sonner";
import { db, type NoteRow } from "@/data/db";
import { MotionProvider } from "@/lib/motion";
import { Component as NotesPage } from "./NotesPage";

const note = (over: Partial<NoteRow>): NoteRow => ({ id: "n1", source: "typed", text: "", createdAt: 1, updatedAt: 1, ...over });
const view = () =>
  render(
    <MotionProvider initial="off">
      <MemoryRouter>
        <NotesPage />
        <Sonner />
      </MemoryRouter>
    </MotionProvider>,
  );

// The toast library captures the pointer on press; jsdom has no pointer capture.
beforeAll(() => {
  Element.prototype.setPointerCapture ??= () => {};
  Element.prototype.releasePointerCapture ??= () => {};
});

afterEach(async () => {
  await db.notes.clear();
  await db.courses.clear();
});

describe("Notes page", () => {
  it("says what to do when there are no notes, and that they are private", async () => {
    view();
    expect(await screen.findByRole("heading", { name: "No notes yet" })).toBeTruthy();
    expect(screen.getByText(/Only you can see these/)).toBeTruthy();
  });

  it("never shows the empty state under an open editor (S9)", async () => {
    view();
    await screen.findByRole("heading", { name: "No notes yet" });
    await userEvent.click(screen.getByRole("button", { name: "New note" }));
    expect(screen.getByRole("textbox", { name: "New note" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "No notes yet" })).toBeNull();
  });

  it("imports a file as a draft headed by its name, saved only when the learner presses Save", async () => {
    view();
    await screen.findByRole("heading", { name: "No notes yet" });
    const input = screen.getByLabelText("Choose a file to import") as HTMLInputElement;
    await userEvent.upload(input, new File(["Round robin uses a time slice."], "cpu_scheduling.md", { type: "text/markdown" }));
    const box = (await screen.findByRole("textbox", { name: "New note" })) as HTMLTextAreaElement;
    expect(box.value.startsWith("# cpu scheduling")).toBe(true);
    expect(box.value).toContain("_From the file cpu_scheduling.md_");
    expect(await db.notes.count()).toBe(0);
    await userEvent.click(screen.getByRole("button", { name: "Save note" }));
    await waitFor(async () => expect((await db.notes.toArray())[0]?.text).toContain("Round robin uses a time slice."));
  });

  it("groups by course, collapsed until opened, and renders Markdown and highlights", async () => {
    await db.notes.bulkPut([
      note({ id: "a", source: "highlight", quote: "stroke volume", courseId: "c1", courseTitle: "Physiology", packId: "p1", unitIndex: 1, unitTitle: "The heart", conceptId: "sv", conceptTitle: "Stroke volume", createdAt: 2, updatedAt: 2 }),
      note({ id: "b", text: "**Preload** is stretch", courseId: "c1", courseTitle: "Physiology", packId: "p1", unitIndex: 1, unitTitle: "The heart", ranOn: "device" }),
    ]);
    view();
    const toggle = await screen.findByRole("button", { name: /Physiology/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("stroke volume")).toBeNull();
    await userEvent.click(toggle);
    expect(screen.getByRole("heading", { name: "The heart" })).toBeTruthy(); // a unit heading shows when it differs from the course
    expect(screen.getByText("Preload").tagName).toBe("STRONG");
    expect(screen.getByText("Highlight:")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open in lesson: Stroke volume" }).getAttribute("href")).toBe("/study/p1/learn/sv?hl=a");
  });

  it("search opens matching groups and hides the rest; Escape clears it", async () => {
    await db.notes.bulkPut([note({ id: "a", text: "Frank–Starling law", courseId: "c1", courseTitle: "Physiology" }), note({ id: "b", text: "Ohm's law", courseId: "c2", courseTitle: "Circuits" })]);
    view();
    const search = await screen.findByRole("searchbox", { name: "Search notes" });
    await userEvent.type(search, "starling");
    expect(screen.getByText("Frank–Starling law")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Circuits/ })).toBeNull();
    await userEvent.type(search, "{Escape}");
    expect(await screen.findByRole("button", { name: /Circuits/ })).toBeTruthy();
    await userEvent.type(search, "nothing-like-this");
    expect(screen.getByText(/No notes match/)).toBeTruthy();
  });

  it("edits a note, and deletes it with Undo", async () => {
    await db.notes.put(note({ id: "a", text: "old words", courseId: "c1", courseTitle: "Physiology" }));
    view();
    await userEvent.click(await screen.findByRole("button", { name: /Physiology/ }));
    await userEvent.click(screen.getByRole("button", { name: "Edit note" }));
    const box = screen.getByRole("textbox", { name: "Edit note" });
    await userEvent.clear(box);
    await userEvent.type(box, "new words");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await db.notes.get("a"))?.text).toBe("new words"));

    await userEvent.click(screen.getByRole("button", { name: "Delete note" }));
    await waitFor(async () => expect(await db.notes.get("a")).toBeUndefined());
    const toast = await screen.findByText("Note deleted");
    await userEvent.click(within(toast.closest("li")!).getByRole("button", { name: "Undo" }));
    await waitFor(async () => expect((await db.notes.get("a"))?.text).toBe("new words"));
  });

  it("saves a typed note", async () => {
    view();
    await userEvent.click(await screen.findByRole("button", { name: "New note" }));
    await userEvent.type(screen.getByRole("textbox", { name: "New note" }), "Ask about venous return");
    await userEvent.click(screen.getByRole("button", { name: "Save note" }));
    await waitFor(async () => expect((await db.notes.toArray()).map((n) => [n.source, n.text])).toEqual([["typed", "Ask about venous return"]]));
  });
});
