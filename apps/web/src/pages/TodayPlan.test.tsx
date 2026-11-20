// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { PackSchema } from "@learning-os/schema";
import { afterEach, describe, expect, it } from "vitest";
import sample from "@/packs/samples/sample-math-8.json";
import { buildToday } from "@/study/today";
import { event, stateFrom } from "@/study/testing";
import { TodayPlanView } from "./TodayPlan";

const pack = PackSchema.parse(sample);
const NOW = 1_700_000_000_000;
const DAY = 86_400_000;
afterEach(cleanup);

function show(events: Parameters<typeof stateFrom>[0], options: { phone?: boolean; now?: number } = {}) {
  const plan = buildToday([{ workspaceId: "w", pack, state: stateFrom(events) }], options.now ?? NOW);
  render(
    <MemoryRouter>
      <TodayPlanView plan={plan} workspaceId="w" phone={options.phone ?? false} />
    </MemoryRouter>,
  );
  return plan;
}

const started = [
  event({ type: "explained", conceptId: "variables-expressions", ts: NOW - 3 * DAY }),
  event({ type: "answered", conceptId: "one-step-equations", questionId: "q-one-add", outcome: "incorrect", ts: NOW - 3 * DAY + 1000 }),
];

describe("Today's plan", () => {
  it("lists the sessions with their time, a Start link to each, and only the first is the primary button", () => {
    const plan = show(started);
    expect(screen.getByRole("heading", { level: 2, name: "Today's plan" })).toBeTruthy();
    expect(screen.getByText(/About \d+ minutes · \d sessions?/)).toBeTruthy();
    const links = screen.getAllByRole("link", { name: /^Start/ });
    expect(links).toHaveLength(plan.rows.length);
    expect(links[0]!.getAttribute("href")).toBe(plan.rows[0]!.to);
    expect(links[0]!.textContent).toBe(`Start: ${plan.rows[0]!.title}`);
    expect(links[0]!.getAttribute("data-variant")).toBe("default");
    for (const link of links.slice(1)) expect(link.getAttribute("data-variant")).toBe("secondary");
    // Cards due come first and open the cards.
    expect(plan.rows[0]!.kind).toBe("cards");
    expect(links[0]!.getAttribute("href")).toBe("/w/w/packs/sample-math-8/cards");
  });

  it("shows a weak concept with the word Weak in its chip, and no run badge anywhere", () => {
    show(started);
    expect(screen.getAllByText(/Weak/).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /On this device|^Cloud|Will run when online/ })).toBeNull();
  });

  it("explains the plan on desktop and leaves the explanation out on a phone", () => {
    show(started);
    const summary = screen.getByText("Why this plan?");
    expect(summary.closest("details")!.textContent).toMatch(/Built on this device from what you've mastered\./);
    cleanup();
    show(started, { phone: true });
    expect(screen.queryByText("Why this plan?")).toBeNull();
  });

  it("shows the streak and each pack's mastery beside the plan", () => {
    const plan = show([
      event({ type: "explained", conceptId: "variables-expressions", ts: NOW - 2 * DAY }),
      event({ type: "explained", conceptId: "variables-expressions", ts: NOW - DAY }),
      event({ type: "explained", conceptId: "variables-expressions", ts: NOW - 1000 }),
    ]);
    const streak = screen.getByRole("region", { name: "Day streak" });
    expect(within(streak).getByText(String(plan.streak.current))).toBeTruthy();
    expect(plan.streak.current).toBe(3);
    expect(screen.getByText("0 of 5 concepts secure")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open the pack" }).getAttribute("href")).toBe("/w/w/packs/sample-math-8");
  });

  it("says Done for today when what was due is done, and Nothing due today when nothing is", () => {
    const done = [
      event({ type: "answered", conceptId: "variables-expressions", questionId: "q-expr-translate", outcome: "incorrect", ts: NOW - 5000 }),
      event({ type: "card_reviewed", conceptId: "variables-expressions", questionId: "q-expr-translate", rating: 4, ts: NOW - 1000 }),
    ];
    const plan = buildToday([{ workspaceId: "w", pack, state: stateFrom(done) }], NOW, 0);
    render(
      <MemoryRouter>
        <TodayPlanView plan={{ ...plan, rows: [] }} workspaceId="w" phone={false} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: "Done for today" })).toBeTruthy();
    cleanup();
    render(
      <MemoryRouter>
        <TodayPlanView plan={{ ...plan, rows: [], studiedToday: false }} workspaceId="w" phone={false} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: "Nothing due today" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open Library" }).getAttribute("href")).toBe("/w/w/library");
  });
});
