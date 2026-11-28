import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/data/db";
import { MotionProvider } from "@/lib/motion";
import { ThemeProvider } from "@/lib/theme";
import type { CatalogCourseListing } from "@/catalog";

const listing = (i: number, over: Partial<CatalogCourseListing> = {}): CatalogCourseListing => ({
  key: `course-${i}~beginner~en`,
  title: `Course ${i}`,
  level: "beginner",
  language: "en",
  kind: "coding",
  unitCount: 4,
  topicCount: 20,
  readyUnits: 2,
  readyTopics: 10,
  pictureKeys: [],
  outline: { units: [{ title: "Unit A", topics: ["One", "Two"] }] },
  ...over,
});
const browse = vi.fn(async () => Array.from({ length: 8 }, (_, i) => listing(i + 1, i === 0 ? { pictureKeys: ["k"] } : {})));
const picture = vi.fn(async (l: { pictureKeys: string[] }) =>
  l.pictureKeys.length ? { url: "https://upload.wikimedia.org/x.jpg", alt: "A test", credit: { author: "Jane Doe", license: "CC BY-SA 4.0", source: "https://commons.wikimedia.org/wiki/File:X.jpg" } } : null,
);
vi.mock("@/catalog", async (orig) => ({
  ...(await orig<typeof import("@/catalog")>()),
  browseCatalogCourses: () => browse(),
  searchCatalogCourses: async () => [],
  catalogCoursePicture: (l: { pictureKeys: string[] }) => picture(l),
}));

import { CoursesPage } from "./CoursesPage";

const renderIt = () =>
  render(
    <ThemeProvider>
      <MotionProvider initial="off">
        <MemoryRouter initialEntries={["/courses"]}>
          <Routes>
            <Route path="/courses" element={<CoursesPage />} />
            <Route path="/course/new" element={<div>new course page</div>} />
          </Routes>
        </MemoryRouter>
      </MotionProvider>
    </ThemeProvider>,
  );

beforeEach(async () => {
  await db.courses.clear();
});

describe("Courses", () => {
  it("lists the learner's courses as rows with their status", async () => {
    await db.courses.put({ id: "c-a", title: "QA Engineer", tone: "ink", unitIndex: 1, unitCount: 3, unitTitle: "x", cardsDue: 0, weakConcepts: [], updatedAt: 2 } as never);
    renderIt();
    const mine = await screen.findByRole("region", { name: "Your courses" });
    expect(await within(mine).findByText("QA Engineer")).toBeTruthy();
    expect(within(mine).getByText("Ready")).toBeTruthy();
  });

  it("shows six catalog courses with meta, units ready and a picture credit, then Show more", async () => {
    renderIt();
    const list = await screen.findByRole("list", { name: "Catalog courses" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(6);
    expect(within(list).getAllByText("Coding, beginner, 4 units, 20 topics")).toHaveLength(6);
    expect(within(list).getAllByText("2 of 4 units ready")).toHaveLength(6);
    expect(await within(list).findByText("Jane Doe, CC BY-SA 4.0")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(within(screen.getByRole("list", { name: "Catalog courses" })).getAllByRole("listitem")).toHaveLength(8);
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("Preview lists the units; Use and pick topics opens New course", async () => {
    renderIt();
    await userEvent.click(await screen.findByRole("button", { name: "Preview Course 2" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(screen.getByText("One, Two")).toBeTruthy();
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Use and pick topics" }));
    expect(await screen.findByText("new course page")).toBeTruthy();
  });
});
