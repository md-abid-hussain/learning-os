import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Diagram as DiagramData } from "@learning-os/schema";
import { Diagram } from "./Diagram";

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><text x="1" y="5" fill="#2563eb" font-size="11">Term</text></svg>';
const data = { id: "d1", format: "svg", content: svg, alt: "An expression with its terms", caption: undefined } as unknown as DiagramData;

describe("Diagram", () => {
  it("draws the pack's SVG with its own colours, on a light panel in dark mode", () => {
    render(<Diagram diagram={data} />);
    const drawing = screen.getByRole("img", { name: "An expression with its terms" });
    expect(drawing.querySelector("text")?.getAttribute("fill")).toBe("#2563eb");
    expect(drawing.className).toContain("dark:bg-[#F7F6F2]");
    expect(drawing.className).toContain("dark:text-[#0E1116]");
  });

  it("still removes what the sanitiser removes", () => {
    render(<Diagram diagram={{ ...data, content: '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect onclick="x()" width="5" height="5"/></svg>' } as DiagramData} />);
    const drawing = screen.getByRole("img", { name: "An expression with its terms" });
    expect(drawing.innerHTML).not.toMatch(/script|onclick/);
    expect(drawing.querySelector("rect")).not.toBeNull();
  });
});
