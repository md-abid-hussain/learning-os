// @vitest-environment jsdom
import { displayLocale } from "@/lib/locale";
import { PackSchema } from "@learning-os/schema";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MotionProvider } from "@/lib/motion";
import { ThemeProvider } from "@/lib/theme";
import sample from "./lib/fixtures/sample-math-8.json";
import { event, stateFrom } from "./lib/testing";

const pack = PackSchema.parse(sample);
const conceptId = pack.questions[0]!.conceptIds[0]!;
let inputs: { pack: typeof pack; state: ReturnType<typeof stateFrom> }[] | undefined;
vi.mock("./lib/useTodayInputs", () => ({ useTodayInputs: () => inputs }));
let courses: { id: string; title: string; examAt?: number }[] = [];
vi.mock("dexie-react-hooks", () => ({ useLiveQuery: () => courses }));

import { Component as Progress } from "./Progress";

const view = () =>
  render(
    <ThemeProvider>
      <MotionProvider initial="off">
        <MemoryRouter>
          <Progress />
        </MemoryRouter>
      </MotionProvider>
    </ThemeProvider>,
  );

afterEach(() => {
  cleanup();
  courses = [];
});

describe("Progress", () => {
  it("says so in the chart when nothing was answered or reviewed in the last seven days, instead of an empty box", () => {
    inputs = [{ pack, state: stateFrom([]) }];
    view();
    expect(screen.getByText("Nothing answered or reviewed in the last seven days.")).toBeTruthy();
  });

  it("shows no sentence over the chart once something was studied, and keeps the tile notes free of a leading dot", () => {
    const now = Date.now();
    inputs = [{ pack, state: stateFrom([event({ type: "answered", conceptId, questionId: pack.questions[0]!.id, outcome: "correct", ts: now - 1000 })]) }];
    view();
    expect(screen.queryByText("Nothing answered or reviewed in the last seven days.")).toBeNull();
    expect(screen.getByText("1 right first time")).toBeTruthy();
  });

  it("keeps the weak concepts of a unit behind a collapsed 'Needs work' summary", () => {
    const now = Date.now();
    inputs = [{ pack, state: stateFrom([event({ type: "answered", conceptId, questionId: pack.questions[0]!.id, outcome: "incorrect", ts: now - 1000 })]) }];
    view();
    const summary = screen.getByText(/^Needs work \(\d\)/);
    const details = summary.closest("details")!;
    expect(details.open).toBe(false);
  });

  it("shows a bar's count above it, and an exam with its date as well as the days left", () => {
    const now = Date.now();
    const q = pack.questions[0]!;
    inputs = [{ pack, state: stateFrom([1, 2, 3].map((i) => event({ type: "answered", conceptId, questionId: q.id, outcome: "correct", ts: now - i * 1000 }))) }];
    courses = [{ id: "c1", title: "Linear equations", examAt: now + 12 * 86_400_000 }];
    view();
    expect(screen.getByText("3", { selector: "span[aria-hidden='true']" })).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Linear equations" }).some((l) => l.getAttribute("href") === "/course/c1")).toBe(true);
    const date = new Intl.DateTimeFormat(displayLocale(), { weekday: "short", day: "numeric", month: "short" }).format(new Date(now + 12 * 86_400_000));
    expect(screen.getByText(date)).toBeTruthy();
    expect(document.body.textContent).toMatch(/in\s*12\s*days/);
  });
});
