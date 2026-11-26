import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SectionToggle } from "./SectionToggle";

const options = [
  { id: "units", label: "Units" },
  { id: "tests", label: "Tests" },
] as const;

describe("SectionToggle", () => {
  it("presses the chosen section and reports a change", async () => {
    const onChange = vi.fn();
    render(<SectionToggle label="Class sections" options={options} value="units" onChange={onChange} />);
    expect(screen.getByRole("button", { name: "Units" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Tests" }).getAttribute("aria-pressed")).toBe("false");
    await userEvent.click(screen.getByRole("button", { name: "Tests" }));
    expect(onChange).toHaveBeenCalledWith("tests");
  });
});
