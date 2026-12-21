// What the city map writes on itself: building names with small icons, a few street names, and
// arrows along the route. Pure functions (no React), so the placement rules can be tested.
import { buildingCenter } from "../lib/plan";
import type { XY } from "../lib/geo";
import type { MapBase } from "../lib/types";

export type MarkKind = "hotel" | "expo" | "resort" | "sight" | "arena" | "shop" | "bus";

/** 24-unit stroke glyphs drawn inside the label's round badge. */
export const GLYPH: Record<MarkKind, string> = {
  hotel: "M3 19V6M3 15h18v4M21 15v-3a3 3 0 0 0-3-3h-7v6M7 12.5a1.8 1.8 0 1 0 0-.01",
  expo: "M3 20h18M5 20V9l7-5 7 5v11M9 20v-5h6v5",
  resort: "M6 21V8l6-5 6 5v13M3 21h18M10 10h1M13 10h1M10 14h1M13 14h1",
  sight: "M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z",
  arena: "M3 10c0-2.8 4-5 9-5s9 2.2 9 5-4 5-9 5-9-2.2-9-5zM3 10v4c0 2.8 4 5 9 5s9-2.2 9-5v-4",
  shop: "M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2",
  bus: "M6 17V6a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v11M6 17h12M6 12h12M8 20v-3M16 20v-3M9 14.5h.01M15 14.5h.01",
};

/** Well-known places that help a newcomer find their way. Tier 1 shows at every zoom, 2 and 3 only closer in.
 * The delegation's own hotel is never named here: it is the "숙소" stop. */
const LANDMARKS: { osm: string; label: string; kind: MarkKind; tier: 1 | 2 | 3 }[] = [
  { osm: "Las Vegas Convention Center", label: "LVCC", kind: "expo", tier: 1 },
  { osm: "Venetian Expo", label: "Venetian Expo", kind: "expo", tier: 1 },
  { osm: "Fontainebleau Resort & Casino", label: "Fontainebleau", kind: "resort", tier: 1 },
  { osm: "Sphere", label: "Sphere", kind: "sight", tier: 1 },
  { osm: "Caesars Forum", label: "Caesars Forum", kind: "expo", tier: 2 },
  { osm: "Resorts World Las Vegas", label: "Resorts World", kind: "resort", tier: 2 },
  { osm: "Wynn Las Vegas", label: "Wynn", kind: "resort", tier: 2 },
  { osm: "Fashion Show Mall", label: "Fashion Show", kind: "shop", tier: 2 },
  { osm: "The LINQ Hotel + Experience", label: "The LINQ", kind: "sight", tier: 2 },
  { osm: "Caesars Palace Hotel and Casino", label: "Caesars Palace", kind: "resort", tier: 2 },
  { osm: "Bellagio Las Vegas", label: "Bellagio", kind: "resort", tier: 2 },
  { osm: "Paris Las Vegas", label: "Paris", kind: "sight", tier: 2 },
  { osm: "T-Mobile Arena", label: "T-Mobile Arena", kind: "arena", tier: 2 },
  { osm: "Hotel MGM Grand Las Vegas", label: "MGM Grand", kind: "resort", tier: 2 },
  { osm: "Westgate Las Vegas Resort & Casino", label: "Westgate", kind: "resort", tier: 3 },
  { osm: "Sahara Las Vegas Hotel & Casino", label: "Sahara", kind: "resort", tier: 3 },
  { osm: "Area15", label: "Area15", kind: "sight", tier: 3 },
];

const ROADS: [string, string][] = [
  ["South Las Vegas Boulevard", "Las Vegas Blvd"],
  ["Paradise Road", "Paradise Rd"],
  ["Sands Avenue", "Sands Ave"],
  ["East Desert Inn Road", "Desert Inn Rd"],
  ["Koval Lane", "Koval Ln"],
  ["East Flamingo Road", "Flamingo Rd"],
];

const HALL_LABEL: Record<string, string> = { west: "West Hall", north: "North Hall", central: "Central Hall", south: "South Hall" };

export interface Landmark { xy: XY; label: string; kind: MarkKind; tier: number }
export interface RoadLabel { xy: XY; text: string; angle: number; len: number }

/** The fixed things on the map, worked out once per map extract. */
export function staticMarks(base: MapBase) {
  const landmarks: Landmark[] = [];
  for (const l of LANDMARKS) {
    const xy = buildingCenter(base, l.osm);
    if (xy) landmarks.push({ xy, label: l.label, kind: l.kind, tier: l.tier });
  }
  const halls = Object.entries(HALL_LABEL).flatMap(([k, label]) => {
    const h = base.halls[k];
    if (!h) return [];
    const [x0, y0, x1, y1] = h.bbox;
    return [{ xy: [(x0 + x1) / 2, (y0 + y1) / 2] as XY, label }];
  });
  // A street name sits on the longest straight piece of that street, turned to run along it.
  const roads: RoadLabel[] = [];
  for (const [osm, text] of ROADS) {
    let best: RoadLabel | undefined;
    for (const [name, , d] of base.osm.roads) {
      if (name !== osm) continue;
      for (const sub of d.split("M").filter(Boolean)) {
        const pts = sub.split("L").map((p) => p.split(",").map(Number) as XY);
        for (let i = 1; i < pts.length; i++) {
          const [ax, ay] = pts[i - 1];
          const [bx, by] = pts[i];
          const len = Math.hypot(bx - ax, by - ay);
          if (!best || len > best.len) {
            let angle = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI;
            if (angle > 90) angle -= 180; // never upside down
            if (angle < -90) angle += 180;
            best = { xy: [(ax + bx) / 2, (ay + by) / 2], text, angle, len };
          }
        }
      }
    }
    if (best) roads.push(best);
  }
  return { landmarks, halls, roads };
}

/** Rough text width in font-size units (Pretendard): Hangul is square, Latin about half that. */
export function textWidth(t: string, fs: number) {
  let w = 0;
  for (const ch of t) w += /[\uac00-\ud7a3]/.test(ch) ? 1 : ch === " " ? 0.3 : /[A-Z0-9]/.test(ch) ? 0.66 : 0.55;
  return w * fs;
}

type Rect = { x: number; y: number; w: number; h: number };
const hit = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export interface Placed { x: number; y: number; w: number; h: number; side: "r" | "l" | "t" | "b" }

/**
 * Greedy label placement: each label tries the right of its point, then the left, above and below,
 * and takes the first spot that covers nothing placed before it. `must` labels always show
 * (on the least crowded side); the others drop out when there is no room.
 */
export function placeLabels(items: { xy: XY; w: number; h: number; gap: number; must?: boolean; center?: boolean; far?: boolean }[], blocked: Rect[], bounds?: Rect): (Placed | null)[] {
  const taken = [...blocked];
  // A spot that runs off the map counts as taken (a name cut at the edge cannot be read).
  const inside = (t: Rect) => !bounds || (t.x >= bounds.x && t.y >= bounds.y && t.x + t.w <= bounds.x + bounds.w && t.y + t.h <= bounds.y + bounds.h);
  return items.map((it) => {
    const [x, y] = it.xy;
    const tries: Placed[] = it.center ? [{ x: x - it.w / 2, y: y - it.h / 2, w: it.w, h: it.h, side: "r" }] : [
      { x: x + it.gap, y: y - it.h / 2, w: it.w, h: it.h, side: "r" },
      { x: x - it.gap - it.w, y: y - it.h / 2, w: it.w, h: it.h, side: "l" },
      { x: x - it.w / 2, y: y - it.gap - it.h, w: it.w, h: it.h, side: "t" },
      { x: x - it.w / 2, y: y + it.gap, w: it.w, h: it.h, side: "b" },
      // Small marks in a busy spot (shuttle stops) may sit a little further off, at the corners too.
      ...(it.far
        ? ([[1, 1], [-1, 1], [1, -1], [-1, -1], [0, 2.4], [0, -2.4], [2.4, 0], [-2.4, 0]] as const).map(([dx, dy]) => ({
            x: dx > 0 ? x + it.gap * Math.abs(dx) : dx < 0 ? x - it.gap * Math.abs(dx) - it.w : x - it.w / 2,
            y: dy > 0 ? y + it.gap * Math.abs(dy) : dy < 0 ? y - it.gap * Math.abs(dy) - it.h : y - it.h / 2,
            w: it.w,
            h: it.h,
            side: (dx > 0 ? "r" : dx < 0 ? "l" : dy < 0 ? "t" : "b") as Placed["side"],
          }))
        : []),
    ];
    let pick = tries.find((t) => inside(t) && !taken.some((b) => hit(t, b)));
    if (!pick && it.must) pick = tries.map((t) => ({ t, n: taken.filter((b) => hit(t, b)).length + (inside(t) ? 0 : 100) })).sort((a, b) => a.n - b.n)[0].t;
    if (pick) taken.push(pick);
    return pick ?? null;
  });
}

/** Points along a leg, for arrows: the street path when known, else the drawn curve sampled. */
export function legPoints(pts: XY[], a: XY, b: XY, bend = 0.12): XY[] {
  if (pts.length > 1) return pts;
  const mx = (a[0] + b[0]) / 2 - (b[1] - a[1]) * bend;
  const my = (a[1] + b[1]) / 2 + (b[0] - a[0]) * bend;
  const out: XY[] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const k = 1 - t;
    out.push([k * k * a[0] + 2 * k * t * mx + t * t * b[0], k * k * a[1] + 2 * k * t * my + t * t * b[1]]);
  }
  return out;
}

/** Arrow heads every `step` along a path, pointing the way of travel, clear of both ends and of `avoid`. */
export function arrowsAlong(pts: XY[], step: number, endGap: number, avoid?: { xy: XY; r: number }, shift = 0): { xy: XY; angle: number }[] {
  const seg = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
  const total = seg.reduce((a, b) => a + b, 0);
  // A short leg still gets one arrow in its middle so the direction is never in doubt.
  if (total < endGap * 1.2) return [];
  const out: { xy: XY; angle: number }[] = [];
  const room = total - endGap * 2;
  const n = Math.max(1, Math.floor(room / step) + 1); // as many as fit, spread evenly from the middle
  const first = endGap + (room - (n - 1) * step) / 2 + shift;
  const at = (d: number) => {
    let i = 0;
    let walked = 0;
    while (i < seg.length - 1 && walked + seg[i] < d) walked += seg[i++];
    const t = seg[i] ? (d - walked) / seg[i] : 0;
    const [ax, ay] = pts[i];
    const [bx, by] = pts[i + 1];
    return { xy: [ax + (bx - ax) * t, ay + (by - ay) * t] as XY, angle: (Math.atan2(by - ay, bx - ax) * 180) / Math.PI };
  };
  const clear = (p: { xy: XY }) => !avoid || Math.hypot(p.xy[0] - avoid.xy[0], p.xy[1] - avoid.xy[1]) >= avoid.r;
  for (let k = 0; k < n; k++) {
    const d = first + k * step;
    if (d > total - endGap) break;
    const p = at(d);
    if (clear(p)) out.push(p);
  }
  // Every arrow fell under the leg's label (a short leg): put one just before or after the label.
  if (!out.length && avoid) {
    for (const d of [total / 2 + avoid.r * 1.3, total / 2 - avoid.r * 1.3]) {
      if (d < endGap * 0.6 || d > total - endGap * 0.6) continue;
      const p = at(d);
      if (clear(p)) return [p];
    }
  }
  return out;
}

/** The same path moved sideways by `d` to the right of the way of travel (y points down), so a leg
 * driven out and back along one street shows as two lanes, each with its own arrows. */
export function offsetLine(pts: XY[], d: number): XY[] {
  if (pts.length < 2 || !d) return pts;
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const n = Math.hypot(dx, dy) || 1;
    return [p[0] - (dy / n) * d, p[1] + (dx / n) * d] as XY;
  });
}

export const pathOf = (pts: XY[]) => "M" + pts.map((p) => `${Math.round(p[0] * 10) / 10},${Math.round(p[1] * 10) / 10}`).join("L");
