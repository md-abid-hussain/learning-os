import { describe, expect, it } from "vitest";
import { lightSchema } from "@/features/course/lib/syllabus";
import { tidyFlows, visualTask, VisualAnswerSchema } from "./turn";

/** Where a JSON Schema node says what a block's `type` must be. */
const blockType = (schema: Record<string, unknown>): unknown =>
  (schema.properties as { blocks: { items: { properties: { type: unknown } } } }).blocks.items.properties.type;

describe("Plot it", () => {
  it("tells the model the block type as an enum, which the cloud model honours (it ignored const)", () => {
    expect(blockType(visualTask("plot", "answer", "question").schema as Record<string, unknown>)).toEqual({ type: "string", enum: ["plot"] });
    expect(lightSchema({ const: "flow", type: "string", maxLength: 3 })).toEqual({ enum: ["flow"], type: "string" });
    expect(lightSchema({ enum: ["a"], const: "a" })).toEqual({ enum: ["a"] });
  });

  it("asks for step() so a shear force or bending moment can change at a load", () => {
    const prompt = JSON.stringify(visualTask("plot", "answer", "question").parts);
    expect(prompt).toMatch(/step\(x - a\)/);
    expect(prompt).toMatch(/leave y out/);
  });

  it("accepts the answer the cloud model gave before the fix, with type \"function_plot\", as a plot", () => {
    const seen = { v: 1, blocks: [{ type: "function_plot", title: "Internal Shear Force and Bending Moment", x: { min: -5, max: 5, label: "x" }, functions: [{ expr: "x^2", label: "Bending Moment M" }] }] };
    const parsed = VisualAnswerSchema.safeParse(seen);
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.blocks[0]!.type).toBe("plot");
    expect((tidyFlows({ v: 1, blocks: [{ type: "Flowchart", nodes: [], edges: [] }]}) as { blocks: { type: string }[] }).blocks[0]!.type).toBe("flow");
  });

  it("still refuses a block type that is neither a schema type nor a known alias", () => {
    for (const type of ["function_plotter", "constructor", "__proto__", "toString"]) {
      expect(VisualAnswerSchema.safeParse({ v: 1, blocks: [{ type, x: { min: 0, max: 1 }, functions: [{ expr: "x" }] }] }).success, type).toBe(false);
    }
  });

  it("validates the shear and moment plot the cloud model now returns", () => {
    const now = { v: 1, blocks: [{ type: "plot", title: "Internal Shear Force V and Bending Moment M (L = 6 m, P = 10 kN at x = 3 m)", x: { min: 0, max: 6 }, functions: [{ expr: "5 - 10*step(x - 3)", label: "Shear force V (kN)" }, { expr: "5*x - 10*(x - 3)*step(x - 3)", label: "Bending moment M (kN*m)" }] }] };
    expect(VisualAnswerSchema.safeParse(now).success).toBe(true);
  });
});
