// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { useOverlay } from "./useOverlay";

function Probe() {
  const overlay = useOverlay("palette");
  const { search } = useLocation();
  return (
    <div>
      <h1 tabIndex={-1}>Page</h1>
      <button onClick={() => overlay.setOpen(true)}>open</button>
      <p data-testid="search">{search}</p>
    </div>
  );
}

afterEach(cleanup);

describe("useOverlay", () => {
  it("lets go of focus held in the page as the overlay opens, so the modal never hides a focused element", () => {
    render(
      <MemoryRouter>
        <Probe />
      </MemoryRouter>,
    );
    screen.getByRole("heading").focus();
    expect(document.activeElement?.tagName).toBe("H1");
    act(() => screen.getByRole("button", { name: "open" }).click());
    expect(screen.getByTestId("search").textContent).toBe("?palette=1");
    expect(document.activeElement).toBe(document.body);
  });
});
