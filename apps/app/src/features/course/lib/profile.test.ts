import type { Course, Unit } from "@learning-os/schema";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/kernel/runtime", () => ({ getKernel: () => null, getModelRoutes: () => null, runTask: vi.fn() }));

import { profileForUnit } from "./build";

const unit = (title: string, topics: string[] = []): Unit => ({ id: "u1", title, order: 0, topics: topics.map((t, i) => ({ id: `t${i}`, title: t })), status: "outline" });
const course = (title: string): Course => ({ id: "c1", title, units: [], exams: [], buildPrefs: { where: "cloud", auto: true, enrichWithWeb: false }, createdAt: 1, updatedAt: 1 }) as Course;

describe("the subject profile of a unit", () => {
  it("is science for circuits and physics, so it asks numeric questions and checks them", () => {
    const p = profileForUnit(course("Circuit Analysis"), unit("Network theorems", ["Thevenin equivalent voltage and current"]), "Voltage, current and resistance in a circuit.");
    expect(p?.id).toBe("science");
    expect(p?.questionMix.numeric).toBeGreaterThan(0);
    expect(p?.verifyNumeric).toBe(true);
  });

  it("is science for structural engineering too (beams, shear, stress), not general", () => {
    const p = profileForUnit(course("Structural Analysis I"), unit("Shear force and bending moment diagrams", ["Sign convention", "Point loads and distributed loads"]), "A beam under a load: shear force, bending moment and deflection in kN.");
    expect(p?.id).toBe("science");
  });

  it("is humanities for law and medicine for physiology", () => {
    expect(profileForUnit(course("Introduction to Contract Law"), unit("Formation"), "The court and the statute: offer, acceptance, consideration, the constitution.")?.id).toBe("humanities");
    expect(profileForUnit(course("Cardiovascular Physiology"), unit("The cardiac cycle"), "Clinical physiology of cardiac pressure in mmHg and blood flow.")?.id).toBe("medicine");
  });

  it("keeps general, which asks no numeric questions, when nothing matches", () => {
    const p = profileForUnit(course("Study skills"), unit("Planning"), "Make a plan.");
    expect(p?.id).toBe("general");
    expect(p?.questionMix.numeric).toBe(0);
  });
});
