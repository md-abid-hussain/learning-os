// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { clearLocalStarts, currentStarts, setRemoteStarts } from "@/ai/startSwitches";
import { StartSwitchesPanel } from "./StartSwitchesPanel";

afterEach(() => {
  cleanup();
  clearLocalStarts();
  setRemoteStarts({});
});

const select = (kind: string) => document.getElementById(`start-${kind}`) as HTMLSelectElement;

describe("the developer start switches", () => {
  it("applies a choice at once and says who switched it", async () => {
    render(<StartSwitchesPanel />);
    await userEvent.selectOptions(select("hint"), "cloud");
    expect(currentStarts().hint).toEqual({ start: "cloud", source: "local" });
    expect(screen.getAllByText("Switched in this browser").length).toBeGreaterThan(0);
    await userEvent.selectOptions(select("hint"), "follow");
    expect(currentStarts().hint).toBeUndefined();
  });

  it("does not offer a switch that breaks a hard limit", () => {
    render(<StartSwitchesPanel />);
    const quickCloud = select("pack.quick").querySelector<HTMLOptionElement>('option[value="cloud"]')!;
    const chatDevice = select("chat").querySelector<HTMLOptionElement>('option[value="device"]')!;
    expect(quickCloud.disabled).toBe(true);
    expect(chatDevice.disabled).toBe(true);
    expect(select("hint").querySelector<HTMLOptionElement>('option[value="cloud"]')!.disabled).toBe(false);
    expect(screen.getByText("Never leaves this device")).toBeTruthy();
  });

  it("shows a Remote Config switch, which a local choice then overrides", async () => {
    setRemoteStarts({ hint: "cloud" });
    render(<StartSwitchesPanel />);
    expect(screen.getByText("Switched by Remote Config")).toBeTruthy();
    await userEvent.selectOptions(select("hint"), "device");
    expect(currentStarts().hint).toBeUndefined();
  });
});
