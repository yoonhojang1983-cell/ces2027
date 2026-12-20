import { describe, expect, it, vi } from "vitest";
vi.mock("../app/lib/plan", () => ({ buildingCenter: () => undefined })); // plan.ts reads localStorage on load
import { arrowsAlong, offsetLine, placeLabels, textWidth } from "../app/components/mapMarks";
import type { XY } from "../app/lib/geo";

describe("map marks", () => {
  it("arrows point the way of travel and stay clear of both ends", () => {
    const line: XY[] = [[0, 0], [100, 0]];
    const a = arrowsAlong(line, 20, 10);
    expect(a.length).toBeGreaterThan(2);
    expect(a.every((p) => p.angle === 0 && p.xy[0] >= 10 && p.xy[0] <= 90)).toBe(true);
    const back = arrowsAlong([...line].reverse(), 20, 10);
    expect(back.every((p) => Math.abs(p.angle) === 180)).toBe(true);
  });

  it("a short leg still gets one arrow, a tiny one none", () => {
    expect(arrowsAlong([[0, 0], [30, 0]], 50, 10)).toHaveLength(1);
    expect(arrowsAlong([[0, 0], [8, 0]], 50, 10)).toHaveLength(0);
  });

  it("the return lane's arrows sit half a step from the outward ones", () => {
    const out = arrowsAlong([[0, 0], [200, 0]], 40, 10).map((p) => p.xy[0]);
    const back = arrowsAlong([[200, 0], [0, 0]], 40, 10, undefined, 20).map((p) => p.xy[0]);
    for (const x of back) expect(Math.min(...out.map((o) => Math.abs(o - x)))).toBeGreaterThanOrEqual(19);
  });

  it("lanes move to the right of travel (y down), so out and back never overlap", () => {
    expect(offsetLine([[0, 0], [10, 0]], 2)[0]).toEqual([0, 2]); // heading east: right is south
    expect(offsetLine([[10, 0], [0, 0]], 2)[0]).toEqual([10, -2]);
  });

  it("labels take another side when the first is taken, and optional ones drop out", () => {
    const placed = placeLabels(
      [
        { xy: [0, 0], w: 10, h: 4, gap: 2, must: true },
        { xy: [0, 0], w: 10, h: 4, gap: 2 },
        { xy: [0, 0], w: 10, h: 4, gap: 2 },
        { xy: [0, 0], w: 10, h: 4, gap: 2 },
        { xy: [0, 0], w: 10, h: 4, gap: 2 },
      ],
      [],
    );
    expect(placed.slice(0, 4).map((p) => p?.side)).toEqual(["r", "l", "t", "b"]);
    expect(placed[4]).toBeNull();
  });

  it("a must label shows even when every side is covered", () => {
    const [p] = placeLabels([{ xy: [0, 0], w: 10, h: 4, gap: 2, must: true }], [{ x: -100, y: -100, w: 200, h: 200 }]);
    expect(p).not.toBeNull();
  });

  it("a label that would run off the map goes to a side that fits", () => {
    const [p] = placeLabels([{ xy: [95, 50], w: 20, h: 4, gap: 2 }], [], { x: 0, y: 0, w: 100, h: 100 });
    expect(p?.side).toBe("l");
  });

  it("a short leg whose middle is under its label still gets one arrow beside the label", () => {
    const a = arrowsAlong([[0, 0], [60, 0]], 50, 10, { xy: [30, 0], r: 8 });
    expect(a).toHaveLength(1);
    expect(Math.abs(a[0].xy[0] - 30)).toBeGreaterThanOrEqual(8);
  });

  it("Hangul is measured wider than Latin", () => {
    expect(textWidth("숙소", 10)).toBeGreaterThan(textWidth("ab", 10));
  });
});
