// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { PackSchema } from "@learning-os/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sample from "@/packs/samples/sample-math-8.json";
import { TooltipProvider } from "@/components/ui/tooltip";
import { event } from "@/study/testing";
import { memoryStudyDeps } from "@/study/testing";
import { usePackState } from "@/study/usePackState";

vi.mock("sonner", () => ({ toast: vi.fn() }));
const getKernel = vi.hoisted(() => vi.fn(() => null));
vi.mock("@/ai/runtime", () => ({ getKernel, useRuntime: () => ({ device: "ready", online: true }) }));

const { Cards } = await import("./Cards");
const { PackProvider } = await import("./PackLayout");

const pack = PackSchema.parse(sample);
const DAY = 86_400_000;

beforeEach(() => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false, onchange: null })) as never;
});
afterEach(() => {
  cleanup();
  getKernel.mockClear();
});

async function setup(missed: { questionId: string; conceptId: string; ago: number }[], query = "") {
  const deps = memoryStudyDeps();
  const now = Date.now();
  await deps.events.append(missed.map((m, i) => event({ type: "answered", conceptId: m.conceptId, questionId: m.questionId, outcome: "incorrect", ts: now - m.ago + i })));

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
        <Cards />
      </PackProvider>
    );
  }
  render(
    <TooltipProvider>
      <MemoryRouter initialEntries={[`/w/w/packs/${pack.id}/cards${query}`]}>
        <Routes>
          <Route path="/w/w/packs/:packId/cards" element={<Harness />} />
        </Routes>
      </MemoryRouter>
    </TooltipProvider>,
  );
  return deps;
}

const two = [
  { questionId: "q-one-add", conceptId: "one-step-equations", ago: 5 * DAY },
  { questionId: "q-two-numeric", conceptId: "two-step-equations", ago: 3 * DAY },
];

describe("Cards", () => {
  it("shows the question as a heading on the front of a section, with a real Show answer button, and the answer side inert", async () => {
    await setup(two);
    expect(await screen.findByRole("heading", { level: 1, name: "Cards" })).toBeTruthy();
    expect(screen.getByText("1 of 2 due")).toBeTruthy();
    const front = screen.getByRole("heading", { level: 2, name: /Solve/ }).closest("section")!;
    expect(front.getAttribute("aria-labelledby")).toBeTruthy();
    expect(front.getAttribute("role")).toBeNull();
    expect(front.getAttribute("aria-label")).toBeNull();
    expect(screen.getByRole("button", { name: /Show answer/ }).tagName).toBe("BUTTON");
    // Both sides are in the page; the one that is not showing is inert.
    const answer = document.querySelector("section[aria-label=Answer]")!;
    expect(answer.hasAttribute("inert")).toBe(true);
    expect(front.hasAttribute("inert")).toBe(false);
    expect(screen.getByText("Cards work with no internet. Mistakes from practice and Snap & Solve become cards automatically.")).toBeTruthy();
  });

  it("turns the card, shows four ratings with the scheduler's intervals, and writes card_reviewed with the pressed rating", async () => {
    const deps = await setup(two);
    await userEvent.click(await screen.findByRole("button", { name: /Show answer/ }));
    const group = screen.getByRole("group", { name: "How well did you know it?" });
    const buttons = group.querySelectorAll("button");
    expect([...buttons].map((b) => b.firstElementChild!.textContent)).toEqual(["Again", "Hard", "Good", "Easy"]);
    for (const b of buttons) expect(b.textContent).toMatch(/(under a minute|\d+ (minute|hour|day|month|year)s?)/);

    await userEvent.click(screen.getByRole("button", { name: /^Good/ }));
    await waitFor(async () => {
      const events = (await deps.events.readAll(pack.id)).filter((e) => e.type === "card_reviewed");
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ questionId: "q-one-add", conceptId: "one-step-equations", rating: 3 });
    });
    expect(screen.getByText("2 of 2 due")).toBeTruthy();
  });

  it("finishes with the count reviewed, the hardest concept, and a link back to Today", async () => {
    const deps = await setup(two);
    await userEvent.click(await screen.findByRole("button", { name: /Show answer/ }));
    await userEvent.click(screen.getByRole("button", { name: /^Again/ }));
    await userEvent.click(await screen.findByRole("button", { name: /Show answer/ }));
    await userEvent.click(screen.getByRole("button", { name: /^Easy/ }));

    expect(await screen.findByText("2 cards reviewed")).toBeTruthy();
    expect(screen.getByText(/Hardest today: solving one-step equations\./)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to Today" }).getAttribute("href")).toBe("/w/w/today");
    await waitFor(async () => expect((await deps.events.readAll(pack.id)).filter((e) => e.type === "card_reviewed").map((e) => e.rating)).toEqual([1, 4]));
  });

  it("uses Space and 1 to 4 only while focus is inside the card session", async () => {
    const deps = await setup(two);
    await screen.findByRole("button", { name: /Show answer/ });
    // Focus outside the session (the page body): nothing happens.
    (document.activeElement as HTMLElement | null)?.blur();
    await userEvent.keyboard(" ");
    await userEvent.keyboard("3");
    expect(screen.queryByRole("group", { name: "How well did you know it?" })).toBeNull();

    // On the card's own button Space turns it, and focus moves to the answer so it is read.
    screen.getByRole("button", { name: /Show answer/ }).focus();
    await userEvent.keyboard(" ");
    const group = await screen.findByRole("group", { name: "How well did you know it?" });
    expect(group).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.closest("section")?.getAttribute("aria-label")).toBe("Answer"));

    // 1 to 4 rate while the back is showing and focus is in the session.
    await userEvent.keyboard("2");
    await waitFor(async () => expect((await deps.events.readAll(pack.id)).filter((e) => e.type === "card_reviewed").map((e) => e.rating)).toEqual([2]));
    // After a rating focus is on the next card's Show answer.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: /Show answer/ })));
  });

  it("makes no Kernel call and shows no run badge", async () => {
    await setup(two);
    await userEvent.click(await screen.findByRole("button", { name: /Show answer/ }));
    await userEvent.click(screen.getByRole("button", { name: /^Good/ }));
    expect(getKernel).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /On this device|^Cloud|Will run when online/ })).toBeNull();
  });

  it("narrows to one concept from the link on Pack home", async () => {
    await setup(two, "?concept=two-step-equations");
    expect(await screen.findByText("1 of 1 due")).toBeTruthy();
    expect(screen.getByText(/Solving two-step equations · Card 1 of 1/)).toBeTruthy();
  });

  it("says no cards are due, and Review anyway offers the ones that are not due yet", async () => {
    // Missed just now: the first review is not due until later today or tomorrow? A just-missed card is due at once, so make it a reviewed one.
    const deps = memoryStudyDeps();
    const now = Date.now();
    await deps.events.append([
      event({ type: "answered", conceptId: "one-step-equations", questionId: "q-one-add", outcome: "incorrect", ts: now - 3 * DAY }),
      event({ type: "card_reviewed", conceptId: "one-step-equations", questionId: "q-one-add", rating: 4, ts: now - 1000 }),
    ]);
    function Harness() {
      const study = usePackState(pack.id, deps);
      if (study.status !== "ready") return null;
      return (
        <PackProvider
          value={{ workspaceId: "w", stored: { workspaceId: "w", packId: pack.id, version: 1, pack, origin: "sample", savedAt: 0 }, pack, state: study.state, record: study.record, base: `/w/w/packs/${pack.id}` }}
        >
          <Cards />
        </PackProvider>
      );
    }
    render(
      <TooltipProvider>
        <MemoryRouter initialEntries={[`/w/w/packs/${pack.id}/cards`]}>
          <Routes>
            <Route path="/w/w/packs/:packId/cards" element={<Harness />} />
          </Routes>
        </MemoryRouter>
      </TooltipProvider>,
    );
    expect(await screen.findByRole("heading", { level: 2, name: "No cards due" })).toBeTruthy();
    expect(screen.getAllByText(/Next review in/).length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole("button", { name: "Review anyway" }));
    expect(await screen.findByText("1 of 1")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Show answer/ })).toBeTruthy();
  });

  it("says No cards due with no Review anyway when there are no cards at all", async () => {
    await setup([]);
    expect(await screen.findByRole("heading", { level: 2, name: "No cards due" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Review anyway" })).toBeNull();
  });
});
