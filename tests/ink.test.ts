import { describe, expect, it } from "vitest";
import { mergeStrokes, pointInPolygon, strokeHit, strokeInLasso, strokesBox, thinPoints, translateStroke } from "@/lib/ink/geometry";
import type { InkStroke } from "@/lib/types";

const s = (id: string, pts: number[], width = 2): InkStroke => ({ id, tool: "pen", color: "#111827", width, pts });

describe("ink geometry", () => {
  it("hits a stroke near its segments and dots", () => {
    const line = s("a", [0, 0, 100, 0]);
    expect(strokeHit(line, 50, 4, 3)).toBe(true);
    expect(strokeHit(line, 50, 10, 3)).toBe(false);
    expect(strokeHit(line, 104, 0, 3)).toBe(true);
    expect(strokeHit(s("dot", [10, 10]), 12, 10, 1.5)).toBe(true);
  });

  it("lassoes strokes that are mostly inside the loop", () => {
    const square = [0, 0, 100, 0, 100, 100, 0, 100];
    expect(pointInPolygon(50, 50, square)).toBe(true);
    expect(pointInPolygon(150, 50, square)).toBe(false);
    expect(strokeInLasso(s("in", [10, 10, 50, 50, 90, 90]), square)).toBe(true);
    expect(strokeInLasso(s("out", [10, 10, 150, 50, 190, 90]), square)).toBe(false);
  });

  it("measures, moves and thins strokes", () => {
    expect(strokesBox([s("a", [10, 20, 30, 40], 4)])).toEqual({ x: 8, y: 18, w: 24, h: 24 });
    expect(strokesBox([])).toBeNull();
    expect(translateStroke(s("a", [1, 2, 3, 4]), 10, -1).pts).toEqual([11, 1, 13, 3]);
    expect(thinPoints([0, 0, 0.1, 0, 0.2, 0, 5, 0, 5.05, 0], 1)).toEqual([0, 0, 5, 0, 5.1, 0]);
  });

  it("merges duplicate page rows without repeating strokes", () => {
    const a = s("a", [0, 0]);
    const b = s("b", [1, 1]);
    expect(mergeStrokes([[a, b], [b, s("c", [2, 2])]]).map((x) => x.id)).toEqual(["a", "b", "c"]);
  });
});
