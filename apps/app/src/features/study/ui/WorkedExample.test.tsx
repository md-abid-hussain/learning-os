// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { WorkedExample } from "./WorkedExample";

afterEach(cleanup);
const example = { problem: "Solve 2x + 3 = 11", steps: ["Subtract 3", "Divide by 2", "x = 4"] } as never;

describe("a worked example", () => {
  it("lists only the opened steps and the next prompt, not a placeholder for every hidden step", () => {
    render(<WorkedExample example={example} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.queryByText(/Hidden until/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show step 1" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByText("Subtract 3")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
  });
});
