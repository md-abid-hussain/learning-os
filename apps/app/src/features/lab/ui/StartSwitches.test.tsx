import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { clearLocalStarts, currentStarts, setRemoteStarts } from "@/kernel/startSwitches";
import { StartSwitches } from "./StartSwitches";

afterEach(() => {
  cleanup();
  clearLocalStarts();
  setRemoteStarts({});
});

const open = async () => {
  render(<StartSwitches />);
  await userEvent.click(screen.getByRole("button", { name: /Start switches/ }));
};
const group = (label: RegExp) => screen.getByRole("radiogroup", { name: label });
const pill = (label: RegExp, name: string) => within(group(label)).getByRole("radio", { name });

describe("start switches", () => {
  it("is collapsed until opened", async () => {
    render(<StartSwitches />);
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.getByRole("button", { name: /Start switches/ }).getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(screen.getByRole("button", { name: /Start switches/ }));
    expect(screen.getAllByRole("radiogroup").length).toBeGreaterThan(5);
  });

  it("applies a choice at once and says who switched it, and Policy clears it", async () => {
    await open();
    await userEvent.click(pill(/Hint/i, "Cloud"));
    expect(currentStarts().hint).toEqual({ start: "cloud", source: "local" });
    expect(pill(/Hint/i, "Cloud").getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("button", { name: /1 switched here/ })).toBeTruthy();
    await userEvent.click(pill(/Hint/i, "Policy"));
    expect(currentStarts().hint).toBeUndefined();
  });

  it("does not offer a switch that breaks a hard limit", async () => {
    await open();
    expect((pill(/^Quick packs from short notes:/, "Cloud") as HTMLButtonElement).disabled).toBe(true);
    expect((pill(/^Conversations:/, "Device") as HTMLButtonElement).disabled).toBe(true);
    expect((pill(/Hint/i, "Cloud") as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows a Remote Config switch, which a local choice then overrides", async () => {
    setRemoteStarts({ hint: "cloud" });
    await open();
    expect(screen.getAllByText(/Remote Config/).length).toBeGreaterThan(0);
    await userEvent.click(pill(/Hint/i, "Device"));
    expect(currentStarts().hint).toBeUndefined();
  });
});
