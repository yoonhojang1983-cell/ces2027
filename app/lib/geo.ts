// Where the day's stops sit on the app's own city map (metres, x east, y south; see plan.toXY).
import { buildingCenter, toXY } from "./plan";
import type { Stop, StopKey } from "./route";
import type { Leg, MapBase, MemberLocation, Seed } from "./types";

export type XY = [number, number];

const HALL: Partial<Record<StopKey, string>> = { lvcc_west: "west", lvcc_north: "north", lvcc_central: "central", lvcc_south: "south" };

export function stopXY(base: MapBase, seed: Seed, key: StopKey): XY | undefined {
  const hall = HALL[key];
  if (hall && base.halls[hall]) {
    const [x0, y0, x1, y1] = base.halls[hall].bbox;
    return [(x0 + x1) / 2, (y0 + y1) / 2];
  }
  if (key === "hotel") return buildingCenter(base, seed.places.find((p) => p.id === "hotel")?.osm ?? "");
  if (key === "fb") return buildingCenter(base, seed.places.find((p) => p.id === "fb")?.osm ?? "Fontainebleau");
  if (key === "venetian") return buildingCenter(base, "Venetian Expo");
  if (key === "lvcc") return buildingCenter(base, "Las Vegas Convention Center");
  return undefined;
}

export interface MapStop extends Stop {
  xy: XY;
  n: number; // order in the day; the hotel start is 0
}

export function placeStops(base: MapBase, seed: Seed, stops: Stop[]): MapStop[] {
  const out: MapStop[] = [];
  stops.forEach((s, i) => {
    const xy = stopXY(base, seed, s.key);
    if (xy) out.push({ ...s, xy, n: i });
  });
  return out;
}

export function memberXY(base: MapBase, l: MemberLocation): XY {
  return toXY(base, l.lat, l.lng);
}

/** A box around the given points, padded and widened to the screen's aspect ratio. */
export function fitBox(points: XY[], aspect: number, pad = 0.18, min = 900): { x: number; y: number; w: number; h: number } {
  if (!points.length) return { x: -900, y: -900, w: 4200, h: 4200 / aspect };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of points) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x);
    y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  let w = Math.max(x1 - x0, min);
  let h = Math.max(y1 - y0, min / aspect);
  w *= 1 + pad * 2;
  h *= 1 + pad * 2;
  if (w / h < aspect) w = h * aspect;
  else h = w / aspect;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

/** A gentle curve between two stops, so legs that share a corridor stay apart. */
export function legPath(a: XY, b: XY, bend = 0.12): string {
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  return `M${a[0]} ${a[1]} Q${mx - dy * bend} ${my + dx * bend} ${b[0]} ${b[1]}`;
}

export interface RoadLeg extends Leg {
  pts: XY[];
}

/** The street path from one building to the next (either direction), or undefined if none is known. */
export function legOf(seed: Seed | null | undefined, a: string, b: string): RoadLeg | undefined {
  const L = seed?.legs;
  if (!L || a === b) return undefined;
  const fw = L[`${a}>${b}`];
  const bw = fw ? undefined : L[`${b}>${a}`];
  let leg = fw ?? bw;
  if (!leg) return undefined;
  let pts = (leg.d.match(/-?\d+(\.\d+)?,-?\d+(\.\d+)?/g) ?? []).map((p) => p.split(",").map(Number) as XY);
  // A ride's place in the path is used only when it fits the path; otherwise the leg is drawn whole.
  const c = leg.cut;
  const okCut = !!c && Number.isInteger(c[0]) && Number.isInteger(c[1]) && c[0] >= 0 && c[0] < c[1] && c[1] < pts.length;
  if (!okCut) leg = { ...leg, cut: undefined };
  if (!bw) return { ...leg, pts, d: "M" + pts.map((p) => p.join(",")).join("L") };
  // The other way round: the path, the ride's place in it and the two stops all turn around.
  pts = pts.reverse();
  const n = pts.length - 1;
  const cut: [number, number] | undefined = leg.cut ? [n - leg.cut[1], n - leg.cut[0]] : undefined;
  return { ...leg, pts, cut, board: leg.alight, alight: leg.board, d: "M" + pts.map((p) => p.join(",")).join("L") };
}

/** How a shuttle leg is made, in words: where to get on (and the walk there, the line), where to get off. */
export function legSteps(leg: Leg | undefined): { board: string; alight: string } | undefined {
  if (!leg || leg.mode !== "shuttle" || !leg.board || !leg.alight) return undefined;
  const min = (s: number) => Math.max(1, Math.round(s / 60));
  return {
    board: `${leg.board.name}${leg.board.s >= 60 ? ` · 도보 ${min(leg.board.s)}분` : ""}${leg.line ? ` · ${leg.line}` : ""}`,
    alight: `${leg.alight.name}${leg.alight.s >= 60 ? ` · 하차 후 도보 ${min(leg.alight.s)}분` : ""}`,
  };
}

/** "도보 7분" or "셔틀 4.0km": what a leg costs, for labels. */
export function legText(leg: Leg | undefined, walk: boolean) {
  if (!leg) return walk ? "도보" : "셔틀";
  return leg.mode === "walk" ? `도보 ${Math.max(1, Math.round(leg.s / 60))}분` : `셔틀 ${(leg.m / 1000).toFixed(1)}km`;
}

/** The point halfway along a path, for a label. */
export function midOf(pts: XY[]): XY {
  if (pts.length < 2) return pts[0] ?? [0, 0];
  const seg = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
  let half = seg.reduce((a, b) => a + b, 0) / 2;
  for (let i = 0; i < seg.length; i++) {
    if (half <= seg[i]) {
      const t = seg[i] ? half / seg[i] : 0;
      return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t];
    }
    half -= seg[i];
  }
  return pts[pts.length - 1];
}
