import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { countLines, emptyHistory, eraseAt, inkReducer, parseDrawing, pressureOf, serializeDrawing, widthAt, type InkHistory, type InkPoint, type Stroke } from "./ink";

const pt = (x: number, y: number, p = 0.5): InkPoint => ({ x, y, p });
const stroke = (id: number, ...points: InkPoint[]): Stroke => ({ id, points });

const pointArb = fc.record({ x: fc.double({ min: 0, max: 1000, noNaN: true }), y: fc.double({ min: 0, max: 600, noNaN: true }), p: fc.double({ min: 0, max: 1, noNaN: true }) });
const strokeArb = fc.record({ id: fc.integer({ min: 1, max: 9999 }), points: fc.array(pointArb, { minLength: 1, maxLength: 12 }) });

describe("pressure and width", () => {
  it("uses a pen's pressure and a steady middle for a mouse or a finger", () => {
    expect(pressureOf({ pointerType: "pen", pressure: 0.8 })).toBe(0.8);
    expect(pressureOf({ pointerType: "pen", pressure: 0 })).toBe(0.5);
    expect(pressureOf({ pointerType: "mouse", pressure: 0.5 })).toBe(0.5);
    expect(pressureOf({ pointerType: "touch", pressure: 1 })).toBe(0.5);
  });
  it("makes harder pressure a thicker line, within bounds", () => {
    expect(widthAt(1)).toBeGreaterThan(widthAt(0));
    fc.assert(fc.property(fc.double({ min: -5, max: 5, noNaN: true }), (p) => widthAt(p) >= 1.5 && widthAt(p) <= 5));
  });
});

describe("undo, redo, clear", () => {
  it("adds, undoes and redoes a stroke", () => {
    let s = inkReducer(emptyHistory(), { type: "add", stroke: stroke(1, pt(0, 0), pt(5, 5)) });
    expect(s.strokes).toHaveLength(1);
    s = inkReducer(s, { type: "undo" });
    expect(s.strokes).toHaveLength(0);
    s = inkReducer(s, { type: "redo" });
    expect(s.strokes).toHaveLength(1);
  });

  it("can undo a Clear", () => {
    let s = inkReducer(emptyHistory(), { type: "add", stroke: stroke(1, pt(0, 0)) });
    s = inkReducer(s, { type: "clear" });
    expect(s.strokes).toHaveLength(0);
    expect(inkReducer(s, { type: "undo" }).strokes).toHaveLength(1);
  });

  it("drops what could be redone when something new is drawn, and ignores undo and redo with nothing to do", () => {
    let s = inkReducer(emptyHistory(), { type: "add", stroke: stroke(1, pt(0, 0)) });
    s = inkReducer(s, { type: "undo" });
    s = inkReducer(s, { type: "add", stroke: stroke(2, pt(1, 1)) });
    expect(s.future).toHaveLength(0);
    expect(inkReducer(emptyHistory(), { type: "undo" })).toEqual(emptyHistory());
    expect(inkReducer(emptyHistory(), { type: "redo" })).toEqual(emptyHistory());
    expect(inkReducer(emptyHistory(), { type: "clear" })).toEqual(emptyHistory());
  });

  it("ignores an empty stroke", () => {
    expect(inkReducer(emptyHistory(), { type: "add", stroke: stroke(1) }).strokes).toHaveLength(0);
  });

  it("property: undoing every change returns to the start, and redoing every undo returns to the end", () => {
    const actionArb = fc.oneof(
      strokeArb.map((s) => ({ type: "add", stroke: s }) as const),
      fc.constant({ type: "clear" } as const),
      pointArb.map((at) => ({ type: "erase", at, radius: 30 }) as const),
    );
    fc.assert(
      fc.property(fc.array(actionArb, { maxLength: 15 }), (actions) => {
        let state: InkHistory = emptyHistory();
        for (const a of actions) state = inkReducer(state, a);
        const end = state.strokes;
        for (let i = 0; i < 200; i += 1) state = inkReducer(state, { type: "undo" });
        expect(state.strokes).toEqual([]);
        for (let i = 0; i < 200; i += 1) state = inkReducer(state, { type: "redo" });
        expect(state.strokes).toEqual(end);
      }),
    );
  });
});

describe("erasing", () => {
  const line = stroke(1, pt(0, 0), pt(100, 0));
  const far = stroke(2, pt(0, 200), pt(100, 200));
  it("removes a stroke the eraser touches, even between two points, and keeps the rest", () => {
    expect(eraseAt([line, far], pt(50, 4), 6).map((s) => s.id)).toEqual([2]);
    expect(eraseAt([line, far], pt(50, 20), 6).map((s) => s.id)).toEqual([1, 2]);
  });
  it("removes a one-point dot it touches", () => {
    expect(eraseAt([stroke(3, pt(10, 10))], pt(12, 10), 5)).toEqual([]);
  });
  it("property: never adds strokes, and an eraser on a stroke point always removes that stroke", () => {
    fc.assert(
      fc.property(fc.array(strokeArb, { maxLength: 8 }), pointArb, fc.double({ min: 1, max: 50, noNaN: true }), (strokes, at, radius) => {
        const kept = eraseAt(strokes, at, radius);
        expect(kept.length).toBeLessThanOrEqual(strokes.length);
        for (const s of kept) expect(strokes).toContain(s);
      }),
    );
    fc.assert(
      fc.property(fc.array(strokeArb, { minLength: 1, maxLength: 6 }), (strokes) => {
        const target = strokes[0]!;
        const kept = eraseAt(strokes, target.points[0]!, 1);
        expect(kept).not.toContain(target);
      }),
    );
  });
});

describe("counting lines", () => {
  const word = (id: number, y: number) => stroke(id, pt(10, y - 10), pt(60, y + 10));
  it("counts none for a blank page and groups strokes that share a line", () => {
    expect(countLines([])).toBe(0);
    expect(countLines([word(1, 50), word(2, 52), word(3, 48)])).toBe(1);
  });
  it("counts a new line when the writing moves down", () => {
    expect(countLines([word(1, 50), word(2, 52), word(3, 130), word(4, 132), word(5, 210)])).toBe(3);
  });
});

describe("saving", () => {
  it("round-trips a drawing", () => {
    const drawing = { width: 1000, height: 600, strokes: [stroke(1, pt(1, 2, 0.3), pt(3, 4))] };
    expect(parseDrawing(serializeDrawing(drawing))).toEqual(drawing);
  });
  it.each([null, "", "not json", "{}", JSON.stringify({ v: 2, width: 1, height: 1, strokes: [] }), JSON.stringify({ v: 1, width: 1000, height: 600, strokes: [{ id: 1, points: [] }] }), JSON.stringify({ v: 1, width: 1000, height: 600, strokes: [{ id: 1, points: [{ x: 1, y: 1, p: 7 }] }] })])(
    "refuses damaged or foreign saved data: %s",
    (text) => {
      expect(parseDrawing(text)).toBeNull();
    },
  );
});
