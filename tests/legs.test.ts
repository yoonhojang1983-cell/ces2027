import { describe, expect, it, vi } from "vitest";

// geo.ts pulls in the trip clock, which reads localStorage on load.
vi.hoisted(() => {
  const g = globalThis as { localStorage?: unknown };
  if (!g.localStorage || typeof (g.localStorage as Storage).getItem !== "function") g.localStorage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
});

import { legOf, legSteps } from "../app/lib/geo";
import type { Seed } from "../app/lib/types";

// A shuttle leg A>B: walk to the stop (points 0-1), ride (1-3), walk on (3-4).
const seed = {
  legs: {
    "a>b": {
      mode: "shuttle",
      d: "M0,0L10,0L20,0L30,0L40,0",
      m: 2000,
      s: 400,
      cut: [1, 3],
      line: "Route 3",
      board: { name: "Stop A", m: 120, s: 100 },
      alight: { name: "Stop B", m: 300, s: 250 },
    },
  },
} as unknown as Seed;

describe("shuttle legs with walks to and from the stops", () => {
  it("keeps the ride's place and the stops as built", () => {
    const l = legOf(seed, "a", "b")!;
    expect(l.cut).toEqual([1, 3]);
    expect(l.pts[l.cut![0]]).toEqual([10, 0]);
    expect(l.board?.name).toBe("Stop A");
  });

  it("turns the ride and the stops around for the way back", () => {
    const l = legOf(seed, "b", "a")!;
    expect(l.pts[0]).toEqual([40, 0]);
    expect(l.cut).toEqual([1, 3]);
    expect(l.pts[l.cut![0]]).toEqual([30, 0]);
    expect(l.pts[l.cut![1]]).toEqual([10, 0]);
    expect(l.board?.name).toBe("Stop B");
    expect(l.alight?.name).toBe("Stop A");
  });

  it("says where to get on and off", () => {
    const st = legSteps(legOf(seed, "a", "b"))!;
    expect(st.board).toBe("Stop A · 도보 2분 · Route 3");
    expect(st.alight).toBe("Stop B · 하차 후 도보 4분");
  });

  it("leaves an older leg without stops as it was", () => {
    const old = { legs: { "a>b": { mode: "shuttle", d: "M0,0L40,0", m: 2000, s: 400 } } } as unknown as Seed;
    expect(legOf(old, "b", "a")!.cut).toBeUndefined();
    expect(legSteps(legOf(old, "a", "b"))).toBeUndefined();
  });
});
