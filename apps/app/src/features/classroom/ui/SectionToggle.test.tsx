import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { panelId, SectionToggle, tabId } from "./SectionToggle";

const options = [
  { id: "units", label: "Units" },
  { id: "tests", label: "Tests" },
  { id: "insights", label: "Insights" },
] as const;
type Id = (typeof options)[number]["id"];

function Harness({ onChange = () => undefined }: { onChange?: (id: Id) => void }) {
  const [value, setValue] = useState<Id>("units");
  return (
    <>
      <SectionToggle label="Class sections" options={options} value={value} onChange={(id) => (setValue(id), onChange(id))} idBase="t" />
      <div role="tabpanel" id={panelId("t")} aria-labelledby={tabId("t", value)}>
        {value}
      </div>
    </>
  );
}

describe("SectionToggle", () => {
  it("is a tablist with one selected tab, in the tab order, tied to its panel", () => {
    render(<Harness />);
    expect(screen.getByRole("tablist", { name: "Class sections" })).toBeTruthy();
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((t) => t.getAttribute("aria-selected"))).toEqual(["true", "false", "false"]);
    expect(tabs.map((t) => t.getAttribute("tabindex"))).toEqual(["0", "-1", "-1"]);
    expect(screen.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe(tabs[0]!.id);
    expect(tabs[0]!.getAttribute("aria-controls")).toBe(screen.getByRole("tabpanel").id);
  });

  it("selects on click and reports the change", async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await userEvent.click(screen.getByRole("tab", { name: "Tests" }));
    expect(onChange).toHaveBeenCalledWith("tests");
    expect(screen.getByRole("tab", { name: "Tests" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tabpanel").textContent).toBe("tests");
  });

  it("moves with the arrow keys, wraps, and Home and End jump; focus follows the selection", async () => {
    render(<Harness />);
    screen.getByRole("tab", { name: "Units" }).focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Tests" }));
    expect(screen.getByRole("tab", { name: "Tests" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tab", { name: "Tests" }).getAttribute("tabindex")).toBe("0");
    expect(screen.getByRole("tab", { name: "Units" }).getAttribute("tabindex")).toBe("-1");
    await userEvent.keyboard("{End}");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Insights" }));
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Units" }));
    await userEvent.keyboard("{ArrowLeft}");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Insights" }));
    await userEvent.keyboard("{Home}");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Units" }));
  });
});
