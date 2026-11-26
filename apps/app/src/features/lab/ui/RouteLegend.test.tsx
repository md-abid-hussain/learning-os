import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RouteLegend } from "./RouteLegend";

describe("RouteLegend", () => {
  it("says what Device and Cloud mean", () => {
    render(<RouteLegend />);
    const list = screen.getByRole("list", { name: "Where AI runs" });
    expect(list.textContent).toMatch(/Device.*offline/);
    expect(list.textContent).toMatch(/Cloud.*connection/);
  });
});
