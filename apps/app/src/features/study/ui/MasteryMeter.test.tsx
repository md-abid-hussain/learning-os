// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MasteryMeter } from "./MasteryMeter";

afterEach(cleanup);

describe("MasteryMeter's word for level 0", () => {
  it("is 'Not started' when nothing was studied, and 'Just started' when something was but no level is reached yet", () => {
    render(<MasteryMeter level={0} />);
    expect(screen.getByRole("img", { name: "Mastery: Not started" })).toBeTruthy();
    cleanup();
    render(<MasteryMeter level={0} started />);
    expect(screen.getByRole("img", { name: "Mastery: Just started" })).toBeTruthy();
    cleanup();
    render(<MasteryMeter level={2} started />);
    expect(screen.getByRole("img", { name: "Mastery: Practising" })).toBeTruthy();
  });
});
