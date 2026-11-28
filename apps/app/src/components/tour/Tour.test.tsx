import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = { status: "ready", isGuest: true };
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => auth }));

import { TourHost, TourOverlay } from "./Tour";
import { TOUR_SEEN_KEY, TOUR_STEPS, placeCard, startTour } from "./steps";

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = "";
});

describe("the tour card", () => {
  it("walks the five steps with Next and Back, then Done closes it", async () => {
    const onClose = vi.fn();
    render(<TourOverlay onClose={onClose} />);
    const dialog = screen.getByRole("dialog", { name: "Ask anything" });
    expect(document.activeElement).toBe(dialog);
    expect(screen.getByText("1 of 5")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("dialog", { name: "Your library" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("dialog", { name: "Ask anything" })).toBeTruthy();
    for (let i = 0; i < TOUR_STEPS.length - 1; i += 1) await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("5 of 5")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("closes on Escape and on Skip", async () => {
    const onClose = vi.fn();
    render(<TourOverlay onClose={onClose} />);
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("keeps Tab inside the card", async () => {
    render(<TourOverlay onClose={vi.fn()} />);
    await userEvent.tab(); // Skip
    await userEvent.tab(); // Next
    await userEvent.tab(); // back to Skip
    expect(document.activeElement?.textContent).toBe("Skip");
  });
});

describe("opening by itself", () => {
  it("opens once for a guest on Home, not again after it was closed, and the Tour row replays it", async () => {
    vi.useFakeTimers();
    const view = render(
      <MemoryRouter initialEntries={["/"]}>
        <TourHost />
      </MemoryRouter>,
    );
    await act(async () => vi.advanceTimersByTime(700));
    expect(screen.getByRole("dialog", { name: "Ask anything" })).toBeTruthy();
    vi.useRealTimers();
    await userEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(localStorage.getItem(TOUR_SEEN_KEY)).toBe("1");
    view.rerender(
      <MemoryRouter initialEntries={["/"]}>
        <TourHost />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => startTour());
    expect(screen.getByRole("dialog", { name: "Ask anything" })).toBeTruthy();
  });
});

describe("placeCard", () => {
  const view = { width: 1280, height: 800 };
  const card = { width: 344, height: 190 };
  it("goes under the target, inside the viewport", () => {
    expect(placeCard({ top: 100, left: 1200, width: 60, height: 32 }, view, card)).toEqual({ top: 144, left: 1280 - 12 - 344, width: 344 });
  });
  it("goes above a target near the bottom, and centres with no target", () => {
    expect(placeCard({ top: 700, left: 20, width: 200, height: 40 }, view, card).top).toBe(700 - 12 - 190);
    expect(placeCard(null, view, card)).toEqual({ top: 305, left: 468, width: 344 });
  });
  it("shrinks on a narrow window", () => {
    expect(placeCard(null, { width: 300, height: 600 }, card).width).toBe(276);
  });
});

describe("tourTarget", () => {
  const box = (el: HTMLElement, w: number) => (el.getBoundingClientRect = () => ({ top: 0, left: 0, width: w, height: w ? 20 : 0, right: w, bottom: w ? 20 : 0, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect);
  it("uses the target on screen, else the menu button for a sidebar step, else Home's Courses section", async () => {
    const { tourTarget } = await import("./Tour");
    document.body.innerHTML = `<button aria-label="Open menu">≡</button><nav><a data-tour="library">Library</a></nav><main><section id="c"><h2>Courses</h2></section></main>`;
    const lib = document.querySelector<HTMLElement>('[data-tour="library"]')!;
    const menu = document.querySelector<HTMLElement>('button[aria-label="Open menu"]')!;
    const courses = document.querySelector<HTMLElement>("#c")!;
    box(lib, 100);
    box(menu, 32);
    box(courses, 600);
    expect(tourTarget("library")).toBe(lib);
    box(lib, 0); // the sidebar is in a closed drawer
    expect(tourTarget("library")).toBe(menu);
    expect(tourTarget("courses")).toBe(courses);
    expect(tourTarget("route")).toBeNull();
  });
});
