// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { PackSchema } from "@learning-os/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sample from "@/packs/samples/sample-math-8.json";
import { TooltipProvider } from "@/components/ui/tooltip";
import { event, memoryStudyDeps } from "@/study/testing";
import { usePackState } from "@/study/usePackState";

const getKernel = vi.hoisted(() => vi.fn(() => null));
vi.mock("@/ai/runtime", () => ({ getKernel, useRuntime: () => ({ device: "ready", online: true }) }));

const { ConceptMap } = await import("./ConceptMap");
const { PackProvider } = await import("./PackLayout");

const withSources = PackSchema.parse({
  ...sample,
  concepts: sample.concepts.map((c, i) => (i === 2 ? { ...c, sourceRefs: [{ sourceId: "src-a", page: 12 }] } : c)),
});
const NOW = Date.now();
const DAY = 86_400_000;
const BASE = `/w/w/packs/${withSources.id}`;

let phone = false;
beforeEach(() => {
  phone = false;
  window.matchMedia = ((query: string) => ({ matches: phone && query.includes("599"), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false, onchange: null })) as never;
  CSS.escape ??= (value: string) => value;
});
afterEach(cleanup);

async function setup(options: { start?: string; studied?: boolean } = {}) {
  const deps = memoryStudyDeps();
  if (options.studied !== false) {
    await deps.events.append([
      event({ type: "explained", conceptId: "variables-expressions", ts: NOW - 2 * DAY }),
      event({ type: "answered", conceptId: "one-step-equations", questionId: "q-one-add", outcome: "correct", ts: NOW - DAY }),
    ]);
  }
  function Harness() {
    const study = usePackState(withSources.id, deps);
    if (study.status !== "ready") return null;
    return (
      <PackProvider
        value={{
          workspaceId: "w",
          stored: { workspaceId: "w", packId: withSources.id, version: 1, pack: withSources, origin: "sample", savedAt: 0 },
          pack: withSources,
          state: study.state,
          record: study.record,
          base: BASE,
        }}
      >
        <ConceptMap />
      </PackProvider>
    );
  }
  function Where() {
    const { pathname, search } = useLocation();
    return <p data-testid="where">{pathname + search}</p>;
  }
  render(
    <TooltipProvider>
      <MemoryRouter initialEntries={[`${BASE}/map${options.start ?? ""}`]}>
        <Routes>
          <Route path="/w/w/packs/:packId/map" element={<Harness />} />
        </Routes>
        <Where />
      </MemoryRouter>
    </TooltipProvider>,
  );
  await screen.findByRole("heading", { level: 1, name: "Map" });
  const user = userEvent.setup();
  return { user };
}
const where = () => screen.getByTestId("where").textContent;
const node = (name: RegExp) => screen.getByRole("button", { name });

describe("Concept map", () => {
  it("opens as a map on desktop: a labelled group of nodes, each saying its mastery in words, with the legend", async () => {
    await setup();
    const map = screen.getByRole("group", { name: /^Concept map of Linear equations: 5 concepts joined by prerequisite links, shaded by mastery\. Use Show as list for a text version\.$/ });
    expect(within(map).getAllByRole("button")).toHaveLength(5);
    expect(node(/^Variables and expressions, mastery 1 of 4: Introduced$/)).toBeTruthy();
    expect(node(/^Variables on both sides, mastery 0 of 4: Not started$/)).toBeTruthy();
    const legend = screen.getByRole("list", { name: "Mastery levels" });
    expect(within(legend).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["0Not started", "1Introduced", "2Practising", "3Secure", "4Mastered"]);
    expect(screen.getByText("Lines join a concept to what it builds on")).toBeTruthy();
    // No model runs on this screen.
    expect(getKernel).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /On this device|Cloud/ })).toBeNull();
  });

  it("choosing a node opens its panel with mastery, links, sources and the three ways in; chips move between concepts", async () => {
    const { user } = await setup();
    await user.click(node(/^Solving two-step equations/));
    expect(where()).toBe(`${BASE}/map?concept=two-step-equations`);
    const panel = await screen.findByRole("complementary", { name: "Solving two-step equations" });
    await waitFor(() => expect(document.activeElement).toBe(within(panel).getByRole("heading", { name: "Solving two-step equations" })));
    expect(within(panel).getByRole("img", { name: /Mastery 0 of 4: Not started/ })).toBeTruthy();
    expect(within(panel).getByText("Not studied yet")).toBeTruthy();
    expect(within(panel).getByRole("button", { name: "Solving one-step equations, mastery 2 of 4" })).toBeTruthy();
    expect(within(panel).getByRole("button", { name: /^Variables on both sides/ })).toBeTruthy();
    // The pack cites page 12 for this concept; the source file itself is not shown.
    expect(within(panel).getByLabelText("Source: page 12")).toBeTruthy();
    expect(within(panel).getByRole("link", { name: "Learn" }).getAttribute("href")).toBe(`${BASE}/learn/two-step-equations`);
    expect(within(panel).getByRole("link", { name: "Practise" }).getAttribute("href")).toBe(`${BASE}/practice/two-step-equations`);
    expect(within(panel).getByRole("link", { name: "Teach it back" }).getAttribute("href")).toBe(`${BASE}/learn/two-step-equations/teach-back`);

    await user.click(within(panel).getByRole("button", { name: /^Variables on both sides/ }));
    expect(where()).toBe(`${BASE}/map?concept=variables-both-sides`);
    expect(await screen.findByRole("complementary", { name: "Variables on both sides" })).toBeTruthy();
  });

  it("Close and Escape shut the panel and put focus back on the node that opened it", async () => {
    const { user } = await setup({ start: "" });
    const opener = node(/^Variables and expressions/);
    opener.focus();
    await user.keyboard("{Enter}");
    const panel = await screen.findByRole("complementary", { name: "Variables and expressions" });
    expect(within(panel).getByText(/^Last practised/)).toBeTruthy();
    await user.click(within(panel).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(where()).toBe(`${BASE}/map`);
    await waitFor(() => expect(document.activeElement).toBe(node(/^Variables and expressions/)));

    await user.keyboard("{Enter}");
    await screen.findByRole("complementary");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("complementary")).toBeNull());
  });

  it("a link with ?concept= opens straight onto that concept", async () => {
    await setup({ start: "?concept=equation-word-problems" });
    expect(await screen.findByRole("complementary", { name: "Word problems with equations" })).toBeTruthy();
    expect(node(/^Word problems with equations/).getAttribute("aria-pressed")).toBe("true");
  });

  it("arrow keys move between nodes along the links, and Enter opens the one in focus", async () => {
    const { user } = await setup();
    node(/^Variables and expressions/).focus();
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(node(/^Solving one-step equations/));
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(node(/^Solving two-step equations/));
    await user.keyboard("{ArrowLeft}");
    expect(document.activeElement).toBe(node(/^Solving one-step equations/));
  });

  it("List shows every concept in the order to learn them with its level as a digit and in words", async () => {
    const { user } = await setup();
    await user.click(screen.getByRole("radio", { name: "List" }));
    const list = screen.getByRole("list", { name: "Concepts in the order to learn them" });
    const rows = within(list).getAllByRole("button");
    expect(rows.map((r) => r.getAttribute("aria-label"))).toEqual([
      "Variables and expressions, mastery 1 of 4: Introduced",
      "Solving one-step equations, mastery 2 of 4: Practising",
      "Solving two-step equations, mastery 0 of 4: Not started",
      "Variables on both sides, mastery 0 of 4: Not started",
      "Word problems with equations, mastery 0 of 4: Not started",
    ]);
    // Deeper concepts are indented one step per level.
    expect(rows.map((r) => (r as HTMLElement).style.paddingLeft)).toEqual(["16px", "32px", "48px", "64px", "64px"]);
    await user.click(rows[2]!);
    expect(await screen.findByRole("complementary", { name: "Solving two-step equations" })).toBeTruthy();
  });

  it("a new pack shows every concept at level 0 and the map still draws", async () => {
    await setup({ studied: false });
    for (const button of within(screen.getByRole("group", { name: /Concept map/ })).getAllByRole("button")) expect(button.getAttribute("aria-label")).toMatch(/mastery 0 of 4: Not started$/);
  });
});

describe("Concept map on a phone", () => {
  it("opens as the list, and a concept opens in a sheet with a Close button that Back would also close", async () => {
    phone = true;
    const { user } = await setup();
    expect(screen.getByRole("radio", { name: "List", checked: true })).toBeTruthy();
    expect(screen.queryByRole("group", { name: /Concept map/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: /^Solving one-step equations/ }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByRole("heading", { name: "Solving one-step equations" })).toBeTruthy();
    expect(within(sheet).getByRole("link", { name: "Learn" })).toBeTruthy();
    await user.click(within(sheet).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(where()).toBe(`${BASE}/map`);
  });
});
