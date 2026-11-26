// @vitest-environment jsdom
import { PackSchema } from "@learning-os/schema";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MotionProvider } from "@/lib/motion";
import sample from "./lib/fixtures/sample-math-8.json";
import { stateFrom } from "./lib/testing";

const pack = PackSchema.parse(sample);
const state = stateFrom([]);
vi.mock("./PackLayout", () => ({ usePack: () => ({ pack, base: "/study/p", state, record: vi.fn(), removeCard: vi.fn() }) }));

import { Component as Cards } from "./Cards";

afterEach(cleanup);

describe("Cards with nothing to review", () => {
  it("says where cards come from in plain words and offers Practice as the way to get some", async () => {
    render(
      <MotionProvider initial="off">
        <MemoryRouter>
          <Cards />
        </MemoryRouter>
      </MotionProvider>,
    );
    expect(await screen.findByText("No cards due")).toBeTruthy();
    expect(screen.getByText(/A card is made when you miss a question in Practice\. It comes back here when it is due/)).toBeTruthy();
    expect(screen.queryByText(/scheduler/i)).toBeNull();
    const practise = screen.getByRole("link", { name: "Practise this unit" });
    expect(practise.getAttribute("href")).toBe("/study/p/practice");
    expect(screen.getByRole("link", { name: "Back to the unit" }).getAttribute("href")).toBe("/study/p");
  });
});
